import { and, desc, eq, gte, ilike, or, sql } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import {
  apiKeys,
  auditLogs,
  externalPartnerLinks,
  notifications,
  recharges,
  tolls,
  transactions,
  tropassCredentials,
  users,
  vehicles,
  webhookDeliveries,
  webhookSubscriptions,
} from '../../src/db/schema.ts';
import { authenticateV1, recordAuditLog, requireScope, type V1Request } from './auth.ts';
import {
  generateCredentialCode,
  generateEnterpriseApiKey,
  generateReferenceCode,
  generateWebhookSecret,
  signTroPassJwt,
  validateWebhookTargetUrl,
} from './crypto.ts';
import { buildOpenApiSpec } from './openapi.ts';
import {
  ALL_V1_SCOPES,
  intersectAllowedScopes,
  NOMELAVO_DEFAULT_SCOPES,
} from './permissions.ts';
import {
  dispatchTroPassEvent,
  testWebhookSubscription,
  WEBHOOK_EVENT_CATALOG,
} from './webhooks.ts';
import { walletPassesRouter } from './walletPasses.ts';

export const v1Router = Router();

const PLATE_REGEX = /^[A-Z]{3}[0-9]{2}[0-9A-Z]$/;

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function sendValidationError(res: Response, parsed: z.ZodSafeParseError<unknown>) {
  res.status(400).json({
    error: 'VALIDATION_ERROR',
    message: 'Los datos enviados no cumplen con el esquema requerido.',
    issues: parsed.error.issues.map((i) => ({
      field: i.path.join('.'),
      message: i.message,
    })),
  });
}

function sendSanitizedDbError(res: Response, context: string, error: unknown) {
  console.error(`[TroPass API v1] ${context}:`, error);
  res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: 'No se pudo completar la operación en este momento. Intenta nuevamente.',
  });
}

// ============================================================================
// 1. PUBLIC OPENAPI 3.1 SPECIFICATION (NO SECRETS, NO DB DATA)
// ============================================================================
v1Router.get('/openapi.json', (req, res) => {
  const proto = req.headers['x-forwarded-proto']?.toString().split(',')[0] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host']?.toString().split(',')[0] || req.get('host') || 'localhost:3000';
  const baseUrl = process.env['APP_URL'] || `${proto}://${host}`;
  res.json(buildOpenApiSpec(baseUrl));
});

// ============================================================================
// ALL REMAINING /api/v1/* ROUTES REQUIRE VERIFIED AUTH (JWT, FIREBASE OR API KEY)
// ============================================================================
v1Router.use(authenticateV1);
v1Router.use('/wallet-passes', walletPassesRouter);

// ============================================================================
// 2. AUTHENTICATION & JWT ISSUANCE
// ============================================================================
const tokenRequestSchema = z.object({
  ttlSeconds: z.number().int().min(300).max(86400).optional().default(3600),
  scopes: z.array(z.string()).max(30).optional(),
});

v1Router.post('/auth/token', async (req: V1Request, res) => {
  const parsed = tokenRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  const auth = req.v1Auth!;
  const requestedScopes = parsed.data.scopes?.length
    ? intersectAllowedScopes(parsed.data.scopes, auth.scopes)
    : auth.scopes;

  if (requestedScopes.length === 0) {
    res.status(403).json({
      error: 'INVALID_SCOPES',
      message: 'Ninguno de los permisos solicitados está autorizado para esta cuenta.',
    });
    return;
  }

  const issued = signTroPassJwt(
    {
      sub: auth.uid,
      uid: auth.uid,
      userId: auth.userId,
      email: auth.email,
      role: auth.role,
      scopes: requestedScopes,
    },
    parsed.data.ttlSeconds
  );

  await recordAuditLog(req, {
    action: 'JWT_TOKEN_ISSUED',
    resourceType: 'auth_token',
    resourceId: issued.payload.jti,
    statusCode: 200,
    metadata: { ttlSeconds: parsed.data.ttlSeconds, scopeCount: requestedScopes.length },
  });

  res.json({
    accessToken: issued.token,
    tokenType: 'Bearer',
    algorithm: 'HS256',
    issuer: 'tropass-api-v1',
    jti: issued.payload.jti,
    expiresAt: issued.expiresAt,
    role: auth.role,
    scopes: requestedScopes,
  });
});

v1Router.get('/auth/me', (req: V1Request, res) => {
  const auth = req.v1Auth!;
  res.json({
    authenticated: true,
    authType: auth.authType,
    uid: auth.uid,
    email: auth.email,
    role: auth.role,
    partnerSlug: auth.partnerSlug ?? null,
    scopes: auth.scopes,
    availableScopes: ALL_V1_SCOPES,
  });
});

// ============================================================================
// 3. USERS
// ============================================================================
v1Router.get('/users/me', requireScope('users:read'), async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const rows = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'USER_NOT_FOUND', message: 'Usuario no encontrado.' });
      return;
    }
    res.json({ user: rows[0] });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /users/me', error);
  }
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  documentType: z.enum(['CC', 'CE', 'NIT', 'PAS']).optional(),
  documentNumber: z.string().trim().max(25).optional(),
  phone: z.string().trim().max(25).optional(),
  city: z.string().trim().max(80).optional(),
  autoPayEnabled: z.boolean().optional(),
  autoRechargeEnabled: z.boolean().optional(),
  autoRechargeThresholdCop: z.number().int().min(10000).max(2000000).optional(),
  autoRechargeAmountCop: z.number().int().min(20000).max(5000000).optional(),
});

v1Router.patch('/users/me', requireScope('users:write'), async (req: V1Request, res) => {
  const parsed = updateUserSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  try {
    const auth = req.v1Auth!;
    const updated = await db
      .update(users)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(eq(users.id, auth.userId))
      .returning();

    await recordAuditLog(req, {
      action: 'USER_PROFILE_UPDATED',
      resourceType: 'user',
      resourceId: auth.userId,
      statusCode: 200,
      metadata: { updatedFields: Object.keys(parsed.data) },
    });

    res.json({ user: updated[0] });
  } catch (error) {
    sendSanitizedDbError(res, 'PATCH /users/me', error);
  }
});

v1Router.get('/users', requireScope('users:admin'), async (_req: V1Request, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        city: users.city,
        walletBalanceCop: users.walletBalanceCop,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(100);

    res.json({ users: rows, count: rows.length });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /users', error);
  }
});

// ============================================================================
// 4. VEHICLES
// ============================================================================
v1Router.get('/vehicles', requireScope('vehicles:read'), async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const rows = await db
      .select({
        vehicle: vehicles,
        credential: tropassCredentials,
      })
      .from(vehicles)
      .leftJoin(tropassCredentials, eq(tropassCredentials.vehicleId, vehicles.id))
      .where(eq(vehicles.userId, auth.userId))
      .orderBy(desc(vehicles.createdAt));

    res.json({
      vehicles: rows.map((r) => ({
        ...r.vehicle,
        credential: r.credential ?? null,
      })),
    });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /vehicles', error);
  }
});

const createVehicleSchema = z.object({
  plate: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .refine((v) => PLATE_REGEX.test(v), 'Placa colombiana inválida (ej. ABC123 o ABC12D).'),
  brand: z.string().trim().min(2).max(50),
  model: z.string().trim().min(1).max(60),
  year: z.number().int().min(1980).max(2030).optional().default(2024),
  color: z.string().trim().min(2).max(40).optional().default('Blanco'),
  category: z.enum(['I', 'II', 'III', 'IV', 'V']).optional().default('I'),
  serviceType: z.enum(['particular', 'publico', 'empresarial']).optional().default('particular'),
  dailyLimitCop: z.number().int().min(0).max(5000000).optional().default(0),
  monthlyLimitCop: z.number().int().min(0).max(50000000).optional().default(0),
});

v1Router.post('/vehicles', requireScope('vehicles:write'), async (req: V1Request, res) => {
  const parsed = createVehicleSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  try {
    const auth = req.v1Auth!;
    const existing = await db
      .select({ id: vehicles.id })
      .from(vehicles)
      .where(and(eq(vehicles.userId, auth.userId), eq(vehicles.plate, parsed.data.plate)))
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({
        error: 'DUPLICATE_PLATE',
        message: `La placa ${parsed.data.plate} ya está registrada en esta cuenta.`,
      });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [veh] = await tx
        .insert(vehicles)
        .values({
          userId: auth.userId,
          ...parsed.data,
        })
        .returning();

      const [cred] = await tx
        .insert(tropassCredentials)
        .values({
          credentialCode: generateCredentialCode(),
          userId: auth.userId,
          vehicleId: veh.id,
          plate: veh.plate,
          category: veh.category,
          status: 'ACTIVE',
          tagProviderStatus: 'NOT_REQUESTED',
          alprOptIn: false,
        })
        .returning();

      await tx.insert(notifications).values({
        userId: auth.userId,
        category: 'CREDENTIAL',
        title: `Credencial TroPass emitida para ${veh.plate}`,
        message: `Se registró ${veh.brand} ${veh.model} (${veh.plate}) con credencial virtual ${cred.credentialCode}.`,
      });

      return { vehicle: veh, credential: cred };
    });

    await recordAuditLog(req, {
      action: 'VEHICLE_REGISTERED',
      resourceType: 'vehicle',
      resourceId: created.vehicle.id,
      statusCode: 201,
      metadata: { plate: created.vehicle.plate, credentialCode: created.credential.credentialCode },
    });

    void dispatchTroPassEvent(auth.userId, 'vehicle.registered', {
      vehicleId: created.vehicle.id,
      plate: created.vehicle.plate,
      category: created.vehicle.category,
      credentialCode: created.credential.credentialCode,
    });

    res.status(201).json(created);
  } catch (error) {
    sendSanitizedDbError(res, 'POST /vehicles', error);
  }
});

const patchVehicleSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'RETIRED']).optional(),
  category: z.enum(['I', 'II', 'III', 'IV', 'V']).optional(),
  color: z.string().trim().min(2).max(40).optional(),
  dailyLimitCop: z.number().int().min(0).max(5000000).optional(),
  monthlyLimitCop: z.number().int().min(0).max(50000000).optional(),
});

v1Router.patch('/vehicles/:id', requireScope('vehicles:write'), async (req: V1Request, res) => {
  const vehicleId = parsePositiveInt(req.params['id'] ?? '');
  if (!vehicleId) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Identificador de vehículo inválido.' });
    return;
  }

  const parsed = patchVehicleSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  try {
    const auth = req.v1Auth!;
    const updated = await db
      .update(vehicles)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(vehicles.id, vehicleId), eq(vehicles.userId, auth.userId)))
      .returning();

    if (updated.length === 0) {
      res.status(404).json({ error: 'VEHICLE_NOT_FOUND', message: 'Vehículo no encontrado.' });
      return;
    }

    await recordAuditLog(req, {
      action: 'VEHICLE_UPDATED',
      resourceType: 'vehicle',
      resourceId: vehicleId,
      statusCode: 200,
      metadata: { updatedFields: Object.keys(parsed.data) },
    });

    void dispatchTroPassEvent(auth.userId, 'vehicle.updated', {
      vehicleId,
      plate: updated[0].plate,
      status: updated[0].status,
    });

    res.json({ vehicle: updated[0] });
  } catch (error) {
    sendSanitizedDbError(res, 'PATCH /vehicles/:id', error);
  }
});

v1Router.delete('/vehicles/:id', requireScope('vehicles:write'), async (req: V1Request, res) => {
  const vehicleId = parsePositiveInt(req.params['id'] ?? '');
  if (!vehicleId) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Identificador de vehículo inválido.' });
    return;
  }

  try {
    const auth = req.v1Auth!;
    const deleted = await db
      .delete(vehicles)
      .where(and(eq(vehicles.id, vehicleId), eq(vehicles.userId, auth.userId)))
      .returning();

    if (deleted.length === 0) {
      res.status(404).json({ error: 'VEHICLE_NOT_FOUND', message: 'Vehículo no encontrado.' });
      return;
    }

    await recordAuditLog(req, {
      action: 'VEHICLE_DELETED',
      resourceType: 'vehicle',
      resourceId: vehicleId,
      statusCode: 200,
      metadata: { plate: deleted[0].plate },
    });

    res.json({ deleted: true, id: vehicleId, plate: deleted[0].plate });
  } catch (error) {
    sendSanitizedDbError(res, 'DELETE /vehicles/:id', error);
  }
});

// ============================================================================
// 5. TROPASS CREDENTIALS
// ============================================================================
v1Router.get('/credentials', requireScope('credentials:read'), async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const rows = await db
      .select()
      .from(tropassCredentials)
      .where(eq(tropassCredentials.userId, auth.userId))
      .orderBy(desc(tropassCredentials.createdAt));

    res.json({ credentials: rows });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /credentials', error);
  }
});

const issueCredentialSchema = z.object({
  vehicleId: z.number().int().positive(),
  alprOptIn: z.boolean().optional().default(false),
});

v1Router.post('/credentials', requireScope('credentials:write'), async (req: V1Request, res) => {
  const parsed = issueCredentialSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  try {
    const auth = req.v1Auth!;
    const vehRows = await db
      .select()
      .from(vehicles)
      .where(and(eq(vehicles.id, parsed.data.vehicleId), eq(vehicles.userId, auth.userId)))
      .limit(1);

    if (vehRows.length === 0) {
      res.status(404).json({ error: 'VEHICLE_NOT_FOUND', message: 'Vehículo no encontrado.' });
      return;
    }

    const existing = await db
      .select()
      .from(tropassCredentials)
      .where(eq(tropassCredentials.vehicleId, parsed.data.vehicleId))
      .limit(1);

    if (existing.length > 0) {
      res.status(200).json({ credential: existing[0], alreadyExisted: true });
      return;
    }

    const veh = vehRows[0];
    const [cred] = await db
      .insert(tropassCredentials)
      .values({
        credentialCode: generateCredentialCode(),
        userId: auth.userId,
        vehicleId: veh.id,
        plate: veh.plate,
        category: veh.category,
        status: 'ACTIVE',
        tagProviderStatus: 'NOT_REQUESTED',
        alprOptIn: parsed.data.alprOptIn,
      })
      .returning();

    await recordAuditLog(req, {
      action: 'CREDENTIAL_ISSUED',
      resourceType: 'credential',
      resourceId: cred.id,
      statusCode: 201,
      metadata: { credentialCode: cred.credentialCode, plate: cred.plate },
    });

    void dispatchTroPassEvent(auth.userId, 'credential.issued', {
      credentialId: cred.id,
      credentialCode: cred.credentialCode,
      plate: cred.plate,
    });

    res.status(201).json({ credential: cred });
  } catch (error) {
    sendSanitizedDbError(res, 'POST /credentials', error);
  }
});

const patchCredentialSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'REVOKED']).optional(),
  tagReference: z
    .string()
    .trim()
    .min(6)
    .max(40)
    .regex(/^[A-Za-z0-9-]+$/, 'Referencia de TAG inválida.')
    .nullable()
    .optional(),
  requestPhysicalTag: z.boolean().optional(),
  alprOptIn: z.boolean().optional(),
});

v1Router.patch('/credentials/:id', requireScope('credentials:write'), async (req: V1Request, res) => {
  const credentialId = parsePositiveInt(req.params['id'] ?? '');
  if (!credentialId) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Identificador de credencial inválido.' });
    return;
  }

  const parsed = patchCredentialSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  try {
    const auth = req.v1Auth!;
    const existingRows = await db
      .select()
      .from(tropassCredentials)
      .where(and(eq(tropassCredentials.id, credentialId), eq(tropassCredentials.userId, auth.userId)))
      .limit(1);

    if (existingRows.length === 0) {
      res.status(404).json({ error: 'CREDENTIAL_NOT_FOUND', message: 'Credencial no encontrada.' });
      return;
    }

    const current = existingRows[0];
    let nextTagProviderStatus = current.tagProviderStatus;
    if (parsed.data.requestPhysicalTag) {
      nextTagProviderStatus = 'REQUESTED';
    }
    // Honest provider lifecycle: registering a physical TAG reference marks it as pending provider confirmation
    // until an authorized IP/REV intermediary confirms activation.
    if (parsed.data.tagReference) {
      nextTagProviderStatus = 'PENDING_PROVIDER_CONFIRMATION';
    } else if (parsed.data.tagReference === null) {
      nextTagProviderStatus = 'NOT_REQUESTED';
    }

    const [updated] = await db
      .update(tropassCredentials)
      .set({
        status: parsed.data.status ?? current.status,
        tagReference:
          parsed.data.tagReference !== undefined ? parsed.data.tagReference : current.tagReference,
        tagProviderStatus: nextTagProviderStatus,
        alprOptIn: parsed.data.alprOptIn !== undefined ? parsed.data.alprOptIn : current.alprOptIn,
        updatedAt: new Date(),
      })
      .where(eq(tropassCredentials.id, credentialId))
      .returning();

    await recordAuditLog(req, {
      action: 'CREDENTIAL_UPDATED',
      resourceType: 'credential',
      resourceId: credentialId,
      statusCode: 200,
      metadata: {
        status: updated.status,
        tagProviderStatus: updated.tagProviderStatus,
        alprOptIn: updated.alprOptIn,
      },
    });

    void dispatchTroPassEvent(auth.userId, 'credential.updated', {
      credentialId: updated.id,
      credentialCode: updated.credentialCode,
      plate: updated.plate,
      status: updated.status,
      tagProviderStatus: updated.tagProviderStatus,
    });

    res.json({ credential: updated });
  } catch (error) {
    sendSanitizedDbError(res, 'PATCH /credentials/:id', error);
  }
});

// ============================================================================
// 6. BALANCES
// ============================================================================
v1Router.get('/balances', requireScope('balances:read'), async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const [userRow] = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
    if (!userRow) {
      res.status(404).json({ error: 'USER_NOT_FOUND', message: 'Usuario no encontrado.' });
      return;
    }

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const recentTx = await db
      .select({
        direction: transactions.direction,
        amountCop: transactions.amountCop,
      })
      .from(transactions)
      .where(and(eq(transactions.userId, auth.userId), gte(transactions.createdAt, thirtyDaysAgo)));

    let credits30dCop = 0;
    let debits30dCop = 0;
    for (const row of recentTx) {
      if (row.direction === 'CREDIT') credits30dCop += row.amountCop;
      else debits30dCop += row.amountCop;
    }

    res.json({
      currency: 'COP',
      walletBalanceCop: userRow.walletBalanceCop,
      lowBalanceAlert: userRow.walletBalanceCop < userRow.autoRechargeThresholdCop,
      autoPayEnabled: userRow.autoPayEnabled,
      autoRechargeEnabled: userRow.autoRechargeEnabled,
      autoRechargeThresholdCop: userRow.autoRechargeThresholdCop,
      autoRechargeAmountCop: userRow.autoRechargeAmountCop,
      summary30d: {
        creditsCop: credits30dCop,
        debitsCop: debits30dCop,
        transactionCount: recentTx.length,
      },
    });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /balances', error);
  }
});

// ============================================================================
// 7. RECHARGES (ATOMIC + IDEMPOTENT)
// ============================================================================
v1Router.get('/recharges', requireScope('recharges:read'), async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const rows = await db
      .select()
      .from(recharges)
      .where(eq(recharges.userId, auth.userId))
      .orderBy(desc(recharges.createdAt))
      .limit(50);

    res.json({ recharges: rows });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /recharges', error);
  }
});

const createRechargeSchema = z.object({
  amountCop: z.number().int().min(10000).max(5000000),
  method: z.enum(['PSE', 'CARD', 'NEQUI', 'ONEPAY', 'CORPORATE_TRANSFER']),
  provider: z.string().trim().min(2).max(40).optional().default('ONEPAY'),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

v1Router.post('/recharges', requireScope('recharges:write'), async (req: V1Request, res) => {
  const parsed = createRechargeSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  try {
    const auth = req.v1Auth!;
    const headerIdem = req.headers['idempotency-key']?.toString().trim();
    const idempotencyKey = parsed.data.idempotencyKey || headerIdem || undefined;

    if (idempotencyKey) {
      const duplicate = await db
        .select()
        .from(recharges)
        .where(and(eq(recharges.userId, auth.userId), eq(recharges.idempotencyKey, idempotencyKey)))
        .limit(1);

      if (duplicate.length > 0) {
        const [u] = await db
          .select({ walletBalanceCop: users.walletBalanceCop })
          .from(users)
          .where(eq(users.id, auth.userId))
          .limit(1);
        res.status(200).json({
          recharge: duplicate[0],
          walletBalanceCop: u?.walletBalanceCop ?? 0,
          idempotentReplay: true,
        });
        return;
      }
    }

    const referenceCode = generateReferenceCode('REC');

    const result = await db.transaction(async (tx) => {
      const [updatedUser] = await tx
        .update(users)
        .set({
          walletBalanceCop: sql`${users.walletBalanceCop} + ${parsed.data.amountCop}`,
          updatedAt: new Date(),
        })
        .where(eq(users.id, auth.userId))
        .returning();

      const [rec] = await tx
        .insert(recharges)
        .values({
          userId: auth.userId,
          amountCop: parsed.data.amountCop,
          method: parsed.data.method,
          provider: parsed.data.provider,
          referenceCode,
          idempotencyKey: idempotencyKey ?? null,
          status: 'COMPLETED',
        })
        .returning();

      const [txn] = await tx
        .insert(transactions)
        .values({
          userId: auth.userId,
          type: 'RECHARGE',
          direction: 'CREDIT',
          amountCop: parsed.data.amountCop,
          balanceAfterCop: updatedUser.walletBalanceCop,
          description: `Recarga billetera TroPass (${parsed.data.method})`,
          referenceCode,
          idempotencyKey: idempotencyKey ? `tx_${idempotencyKey}` : null,
          channel: parsed.data.provider === 'ONEPAY' ? 'ONEPAY' : 'API_V1',
          status: 'POSTED',
          metadata: { method: parsed.data.method, provider: parsed.data.provider },
        })
        .returning();

      await tx.insert(notifications).values({
        userId: auth.userId,
        category: 'WALLET',
        title: 'Recarga acreditada en tu billetera',
        message: `Se acreditaron $${parsed.data.amountCop.toLocaleString('es-CO')} COP vía ${parsed.data.method}. Referencia ${referenceCode}.`,
      });

      return { recharge: rec, transaction: txn, walletBalanceCop: updatedUser.walletBalanceCop };
    });

    await recordAuditLog(req, {
      action: 'WALLET_RECHARGED',
      resourceType: 'recharge',
      resourceId: result.recharge.id,
      statusCode: 201,
      metadata: { amountCop: parsed.data.amountCop, method: parsed.data.method, referenceCode },
    });

    void dispatchTroPassEvent(auth.userId, 'wallet.recharged', {
      rechargeId: result.recharge.id,
      referenceCode,
      amountCop: parsed.data.amountCop,
      walletBalanceCop: result.walletBalanceCop,
    });

    res.status(201).json(result);
  } catch (error) {
    sendSanitizedDbError(res, 'POST /recharges', error);
  }
});

// ============================================================================
// 8. TRANSACTIONS
// ============================================================================
v1Router.get('/transactions', requireScope('transactions:read'), async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const rawLimit = Number.parseInt(String(req.query['limit'] ?? '50'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 50;
    const typeFilter = typeof req.query['type'] === 'string' ? req.query['type'].trim() : '';

    const conditions = [eq(transactions.userId, auth.userId)];
    if (typeFilter) {
      conditions.push(eq(transactions.type, typeFilter));
    }

    const rows = await db
      .select()
      .from(transactions)
      .where(and(...conditions))
      .orderBy(desc(transactions.createdAt))
      .limit(limit);

    res.json({ transactions: rows, count: rows.length });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /transactions', error);
  }
});

// ============================================================================
// 9. TOLLS & ATOMIC TOLL CHARGE
// ============================================================================
v1Router.get('/tolls', requireScope('tolls:read'), async (req: V1Request, res) => {
  try {
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
    const department =
      typeof req.query['department'] === 'string' ? req.query['department'].trim() : '';

    const conditions = [eq(tolls.active, true)];
    if (department) {
      conditions.push(ilike(tolls.department, `%${department}%`));
    }
    if (q) {
      const searchCond = or(
        ilike(tolls.name, `%${q}%`),
        ilike(tolls.corridor, `%${q}%`),
        ilike(tolls.stationCode, `%${q}%`)
      );
      if (searchCond) conditions.push(searchCond);
    }

    const rows = await db
      .select()
      .from(tolls)
      .where(and(...conditions))
      .orderBy(tolls.name);

    res.json({ tolls: rows, count: rows.length });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /tolls', error);
  }
});

const tollChargeSchema = z.object({
  vehicleId: z.number().int().positive(),
  stationCode: z.string().trim().min(3).max(40),
  channel: z.enum(['API_V1', 'RFID', 'IPREV', 'PARTNER_API']).optional().default('API_V1'),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});

v1Router.post('/tolls/charge', requireScope('tolls:charge'), async (req: V1Request, res) => {
  const parsed = tollChargeSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  try {
    const auth = req.v1Auth!;
    const headerIdem = req.headers['idempotency-key']?.toString().trim();
    const idempotencyKey = parsed.data.idempotencyKey || headerIdem || undefined;

    if (idempotencyKey) {
      const existingTx = await db
        .select()
        .from(transactions)
        .where(
          and(eq(transactions.userId, auth.userId), eq(transactions.idempotencyKey, idempotencyKey))
        )
        .limit(1);
      if (existingTx.length > 0) {
        res.status(200).json({ transaction: existingTx[0], idempotentReplay: true });
        return;
      }
    }

    const [veh] = await db
      .select()
      .from(vehicles)
      .where(and(eq(vehicles.id, parsed.data.vehicleId), eq(vehicles.userId, auth.userId)))
      .limit(1);

    if (!veh) {
      res.status(404).json({ error: 'VEHICLE_NOT_FOUND', message: 'Vehículo no encontrado.' });
      return;
    }

    const [cred] = await db
      .select()
      .from(tropassCredentials)
      .where(eq(tropassCredentials.vehicleId, veh.id))
      .limit(1);

    if (!cred || cred.status !== 'ACTIVE') {
      res.status(409).json({
        error: 'CREDENTIAL_INACTIVE',
        message: 'La credencial TroPass del vehículo no se encuentra activa.',
      });
      return;
    }

    const [toll] = await db
      .select()
      .from(tolls)
      .where(and(eq(tolls.stationCode, parsed.data.stationCode), eq(tolls.active, true)))
      .limit(1);

    if (!toll) {
      res.status(404).json({ error: 'TOLL_NOT_FOUND', message: 'Estación de peaje no encontrada.' });
      return;
    }

    const tariffCop = toll.tariffsCop[veh.category] ?? toll.tariffsCop['I'] ?? 12100;

    // Enforce per-vehicle daily spending limit when configured
    if (veh.dailyLimitCop > 0) {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const dayDebits = await db
        .select({ amountCop: transactions.amountCop })
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, auth.userId),
            eq(transactions.vehicleId, veh.id),
            eq(transactions.direction, 'DEBIT'),
            gte(transactions.createdAt, startOfDay)
          )
        );
      const spentToday = dayDebits.reduce((sum, r) => sum + r.amountCop, 0);
      if (spentToday + tariffCop > veh.dailyLimitCop) {
        res.status(422).json({
          error: 'VEHICLE_DAILY_LIMIT_EXCEEDED',
          message: `El paso excede el límite diario configurado para ${veh.plate} ($${veh.dailyLimitCop.toLocaleString('es-CO')} COP).`,
        });
        return;
      }
    }

    const referenceCode = generateReferenceCode('PEA');

    const chargeResult = await db.transaction(async (tx) => {
      const updatedUsers = await tx
        .update(users)
        .set({
          walletBalanceCop: sql`${users.walletBalanceCop} - ${tariffCop}`,
          updatedAt: new Date(),
        })
        .where(and(eq(users.id, auth.userId), gte(users.walletBalanceCop, tariffCop)))
        .returning();

      if (updatedUsers.length === 0) {
        return { insufficientFunds: true as const };
      }

      const updatedUser = updatedUsers[0];
      const [txn] = await tx
        .insert(transactions)
        .values({
          userId: auth.userId,
          vehicleId: veh.id,
          tollId: toll.id,
          type: 'TOLL_CHARGE',
          direction: 'DEBIT',
          amountCop: tariffCop,
          balanceAfterCop: updatedUser.walletBalanceCop,
          description: `${toll.name} · Cat. ${veh.category} (${veh.plate})`,
          referenceCode,
          idempotencyKey: idempotencyKey ?? null,
          channel: parsed.data.channel,
          status: 'POSTED',
          metadata: {
            stationCode: toll.stationCode,
            operatorCode: toll.operatorCode,
            plate: veh.plate,
            credentialCode: cred.credentialCode,
          },
        })
        .returning();

      await tx.insert(notifications).values({
        userId: auth.userId,
        category: 'TOLL',
        title: `Peaje cobrado: ${toll.name}`,
        message: `Vehículo ${veh.plate} · $${tariffCop.toLocaleString('es-CO')} COP. Saldo restante: $${updatedUser.walletBalanceCop.toLocaleString('es-CO')} COP.`,
      });

      if (updatedUser.walletBalanceCop < updatedUser.autoRechargeThresholdCop) {
        await tx.insert(notifications).values({
          userId: auth.userId,
          category: 'WALLET',
          title: 'Alerta de saldo bajo en TroPass',
          message: `Tu saldo ($${updatedUser.walletBalanceCop.toLocaleString('es-CO')} COP) está por debajo del umbral de $${updatedUser.autoRechargeThresholdCop.toLocaleString('es-CO')} COP.`,
        });
      }

      return {
        insufficientFunds: false as const,
        transaction: txn,
        walletBalanceCop: updatedUser.walletBalanceCop,
      };
    });

    if (chargeResult.insufficientFunds) {
      await recordAuditLog(req, {
        action: 'TOLL_CHARGE_DECLINED_BALANCE',
        resourceType: 'toll',
        resourceId: toll.stationCode,
        statusCode: 402,
        metadata: { plate: veh.plate, tariffCop },
      });
      res.status(402).json({
        error: 'INSUFFICIENT_BALANCE',
        message: `Saldo insuficiente para cubrir la tarifa de $${tariffCop.toLocaleString('es-CO')} COP en ${toll.name}.`,
        requiredCop: tariffCop,
      });
      return;
    }

    await recordAuditLog(req, {
      action: 'TOLL_CHARGED',
      resourceType: 'transaction',
      resourceId: chargeResult.transaction.id,
      statusCode: 201,
      metadata: {
        stationCode: toll.stationCode,
        plate: veh.plate,
        tariffCop,
        referenceCode,
      },
    });

    void dispatchTroPassEvent(auth.userId, 'toll.charged', {
      transactionId: chargeResult.transaction.id,
      referenceCode,
      stationCode: toll.stationCode,
      tollName: toll.name,
      plate: veh.plate,
      amountCop: tariffCop,
      walletBalanceCop: chargeResult.walletBalanceCop,
    });

    res.status(201).json({
      transaction: chargeResult.transaction,
      walletBalanceCop: chargeResult.walletBalanceCop,
    });
  } catch (error) {
    sendSanitizedDbError(res, 'POST /tolls/charge', error);
  }
});

// ============================================================================
// 10. NOTIFICATIONS
// ============================================================================
v1Router.get('/notifications', requireScope('notifications:read'), async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, auth.userId))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    res.json({ notifications: rows });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /notifications', error);
  }
});

const createNotificationSchema = z.object({
  category: z.enum(['TOLL', 'WALLET', 'CREDENTIAL', 'PARTNER', 'SECURITY', 'SYSTEM']).default('SYSTEM'),
  title: z.string().trim().min(2).max(120),
  message: z.string().trim().min(2).max(500),
});

v1Router.post('/notifications', requireScope('notifications:write'), async (req: V1Request, res) => {
  const parsed = createNotificationSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  try {
    const auth = req.v1Auth!;
    const [created] = await db
      .insert(notifications)
      .values({
        userId: auth.userId,
        ...parsed.data,
      })
      .returning();

    res.status(201).json({ notification: created });
  } catch (error) {
    sendSanitizedDbError(res, 'POST /notifications', error);
  }
});

v1Router.patch('/notifications/:id/read', requireScope('notifications:write'), async (req: V1Request, res) => {
  const notifId = parsePositiveInt(req.params['id'] ?? '');
  if (!notifId) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Identificador inválido.' });
    return;
  }

  try {
    const auth = req.v1Auth!;
    const updated = await db
      .update(notifications)
      .set({ read: true })
      .where(and(eq(notifications.id, notifId), eq(notifications.userId, auth.userId)))
      .returning();

    if (updated.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Notificación no encontrada.' });
      return;
    }

    res.json({ notification: updated[0] });
  } catch (error) {
    sendSanitizedDbError(res, 'PATCH /notifications/:id/read', error);
  }
});

// ============================================================================
// 11. ENTERPRISE & PARTNER API KEYS (SHA-256 HASHED AT REST)
// ============================================================================
v1Router.get('/api-keys', requireScope('api_keys:manage'), async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const rows = await db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        partnerSlug: apiKeys.partnerSlug,
        scopes: apiKeys.scopes,
        status: apiKeys.status,
        lastUsedAt: apiKeys.lastUsedAt,
        expiresAt: apiKeys.expiresAt,
        createdAt: apiKeys.createdAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.ownerUserId, auth.userId))
      .orderBy(desc(apiKeys.createdAt));

    res.json({ apiKeys: rows });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /api-keys', error);
  }
});

const createApiKeySchema = z.object({
  name: z.string().trim().min(3).max(80),
  partnerSlug: z.enum(['no-me-lavo', 'enterprise']).nullable().optional(),
  scopes: z.array(z.string()).min(1).max(25).optional(),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

v1Router.post('/api-keys', requireScope('api_keys:manage'), async (req: V1Request, res) => {
  const parsed = createApiKeySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  try {
    const auth = req.v1Auth!;
    const defaultScopes =
      parsed.data.partnerSlug === 'no-me-lavo'
        ? [...NOMELAVO_DEFAULT_SCOPES]
        : ['vehicles:read', 'credentials:read', 'balances:read', 'transactions:read', 'tolls:read'];

    const requested = parsed.data.scopes ?? defaultScopes;
    const grantedScopes = intersectAllowedScopes(requested, auth.scopes);
    if (grantedScopes.length === 0) {
      res.status(403).json({
        error: 'INVALID_SCOPES',
        message: 'No puedes emitir una clave con permisos superiores a los de tu cuenta.',
      });
      return;
    }

    const generated = generateEnterpriseApiKey(parsed.data.partnerSlug);
    const expiresAt = parsed.data.expiresInDays
      ? new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const [created] = await db
      .insert(apiKeys)
      .values({
        ownerUserId: auth.userId,
        name: parsed.data.name,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        partnerSlug: parsed.data.partnerSlug ?? null,
        scopes: grantedScopes,
        status: 'ACTIVE',
        expiresAt,
      })
      .returning({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        partnerSlug: apiKeys.partnerSlug,
        scopes: apiKeys.scopes,
        status: apiKeys.status,
        expiresAt: apiKeys.expiresAt,
        createdAt: apiKeys.createdAt,
      });

    await recordAuditLog(req, {
      action: 'API_KEY_CREATED',
      resourceType: 'api_key',
      resourceId: created.id,
      statusCode: 201,
      metadata: {
        name: created.name,
        keyPrefix: created.keyPrefix,
        partnerSlug: created.partnerSlug,
        scopes: grantedScopes,
      },
    });

    res.status(201).json({
      apiKey: created,
      // Returned ONCE at creation time; TroPass stores only the SHA-256 digest.
      secretKeyOnce: generated.rawKey,
    });
  } catch (error) {
    sendSanitizedDbError(res, 'POST /api-keys', error);
  }
});

v1Router.delete('/api-keys/:id', requireScope('api_keys:manage'), async (req: V1Request, res) => {
  const keyId = parsePositiveInt(req.params['id'] ?? '');
  if (!keyId) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Identificador inválido.' });
    return;
  }

  try {
    const auth = req.v1Auth!;
    const revoked = await db
      .update(apiKeys)
      .set({ status: 'REVOKED' })
      .where(and(eq(apiKeys.id, keyId), eq(apiKeys.ownerUserId, auth.userId)))
      .returning({ id: apiKeys.id, keyPrefix: apiKeys.keyPrefix, name: apiKeys.name });

    if (revoked.length === 0) {
      res.status(404).json({ error: 'API_KEY_NOT_FOUND', message: 'Clave API no encontrada.' });
      return;
    }

    await recordAuditLog(req, {
      action: 'API_KEY_REVOKED',
      resourceType: 'api_key',
      resourceId: keyId,
      statusCode: 200,
      metadata: { keyPrefix: revoked[0].keyPrefix },
    });

    res.json({ revoked: true, id: keyId });
  } catch (error) {
    sendSanitizedDbError(res, 'DELETE /api-keys/:id', error);
  }
});

// ============================================================================
// 12. WEBHOOK SUBSCRIPTIONS & SIGNED DELIVERIES
// ============================================================================
v1Router.get('/webhooks', requireScope('webhooks:manage'), async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const subs = await db
      .select({
        id: webhookSubscriptions.id,
        name: webhookSubscriptions.name,
        partnerSlug: webhookSubscriptions.partnerSlug,
        targetUrl: webhookSubscriptions.targetUrl,
        events: webhookSubscriptions.events,
        signingSecretHint: webhookSubscriptions.signingSecretHint,
        active: webhookSubscriptions.active,
        createdAt: webhookSubscriptions.createdAt,
      })
      .from(webhookSubscriptions)
      .where(eq(webhookSubscriptions.ownerUserId, auth.userId))
      .orderBy(desc(webhookSubscriptions.createdAt));

    const subIds = subs.map((s) => s.id);
    const deliveries =
      subIds.length > 0
        ? await db
            .select({
              id: webhookDeliveries.id,
              subscriptionId: webhookDeliveries.subscriptionId,
              eventId: webhookDeliveries.eventId,
              eventType: webhookDeliveries.eventType,
              signatureHeader: webhookDeliveries.signatureHeader,
              httpStatus: webhookDeliveries.httpStatus,
              delivered: webhookDeliveries.delivered,
              responseExcerpt: webhookDeliveries.responseExcerpt,
              createdAt: webhookDeliveries.createdAt,
            })
            .from(webhookDeliveries)
            .innerJoin(
              webhookSubscriptions,
              eq(webhookDeliveries.subscriptionId, webhookSubscriptions.id)
            )
            .where(eq(webhookSubscriptions.ownerUserId, auth.userId))
            .orderBy(desc(webhookDeliveries.createdAt))
            .limit(25)
        : [];

    res.json({
      subscriptions: subs,
      deliveries,
      supportedEvents: WEBHOOK_EVENT_CATALOG,
    });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /webhooks', error);
  }
});

const createWebhookSchema = z.object({
  name: z.string().trim().min(3).max(80),
  partnerSlug: z.enum(['no-me-lavo', 'enterprise']).nullable().optional(),
  targetUrl: z.string().trim().url().max(300),
  events: z.array(z.string()).min(1).max(20),
});

v1Router.post('/webhooks', requireScope('webhooks:manage'), async (req: V1Request, res) => {
  const parsed = createWebhookSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(res, parsed);
    return;
  }

  const urlCheck = validateWebhookTargetUrl(parsed.data.targetUrl);
  if (!urlCheck.ok) {
    res.status(400).json({ error: 'INVALID_WEBHOOK_URL', message: urlCheck.reason });
    return;
  }

  const validSet = new Set<string>([...WEBHOOK_EVENT_CATALOG, '*']);
  const filteredEvents = Array.from(new Set(parsed.data.events.filter((ev) => validSet.has(ev))));
  if (filteredEvents.length === 0) {
    res.status(400).json({
      error: 'INVALID_EVENTS',
      message: 'Selecciona al menos un evento válido para la suscripción.',
    });
    return;
  }

  try {
    const auth = req.v1Auth!;
    const secretBundle = generateWebhookSecret();
    const [created] = await db
      .insert(webhookSubscriptions)
      .values({
        ownerUserId: auth.userId,
        name: parsed.data.name,
        partnerSlug: parsed.data.partnerSlug ?? null,
        targetUrl: urlCheck.url,
        events: filteredEvents,
        signingSecretHint: secretBundle.hint,
        signingSecretHash: secretBundle.hash,
        signingSecretEnc: secretBundle.encrypted,
        active: true,
      })
      .returning({
        id: webhookSubscriptions.id,
        name: webhookSubscriptions.name,
        partnerSlug: webhookSubscriptions.partnerSlug,
        targetUrl: webhookSubscriptions.targetUrl,
        events: webhookSubscriptions.events,
        signingSecretHint: webhookSubscriptions.signingSecretHint,
        active: webhookSubscriptions.active,
        createdAt: webhookSubscriptions.createdAt,
      });

    await recordAuditLog(req, {
      action: 'WEBHOOK_CREATED',
      resourceType: 'webhook',
      resourceId: created.id,
      statusCode: 201,
      metadata: { name: created.name, partnerSlug: created.partnerSlug, events: filteredEvents },
    });

    res.status(201).json({
      subscription: created,
      signingSecretOnce: secretBundle.rawSecret,
    });
  } catch (error) {
    sendSanitizedDbError(res, 'POST /webhooks', error);
  }
});

v1Router.post('/webhooks/:id/test', requireScope('webhooks:manage'), async (req: V1Request, res) => {
  const subId = parsePositiveInt(req.params['id'] ?? '');
  if (!subId) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Identificador inválido.' });
    return;
  }

  try {
    const auth = req.v1Auth!;
    const rows = await db
      .select()
      .from(webhookSubscriptions)
      .where(
        and(eq(webhookSubscriptions.id, subId), eq(webhookSubscriptions.ownerUserId, auth.userId))
      )
      .limit(1);

    if (rows.length === 0) {
      res.status(404).json({ error: 'WEBHOOK_NOT_FOUND', message: 'Suscripción no encontrada.' });
      return;
    }

    const delivery = await testWebhookSubscription(rows[0]);
    await recordAuditLog(req, {
      action: 'WEBHOOK_TEST_DISPATCHED',
      resourceType: 'webhook',
      resourceId: subId,
      statusCode: 200,
      metadata: { eventId: delivery.eventId, delivered: delivery.delivered, httpStatus: delivery.httpStatus },
    });

    res.json({ delivery });
  } catch (error) {
    sendSanitizedDbError(res, 'POST /webhooks/:id/test', error);
  }
});

v1Router.delete('/webhooks/:id', requireScope('webhooks:manage'), async (req: V1Request, res) => {
  const subId = parsePositiveInt(req.params['id'] ?? '');
  if (!subId) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Identificador inválido.' });
    return;
  }

  try {
    const auth = req.v1Auth!;
    const deleted = await db
      .delete(webhookSubscriptions)
      .where(
        and(eq(webhookSubscriptions.id, subId), eq(webhookSubscriptions.ownerUserId, auth.userId))
      )
      .returning({ id: webhookSubscriptions.id });

    if (deleted.length === 0) {
      res.status(404).json({ error: 'WEBHOOK_NOT_FOUND', message: 'Suscripción no encontrada.' });
      return;
    }

    await recordAuditLog(req, {
      action: 'WEBHOOK_DELETED',
      resourceType: 'webhook',
      resourceId: subId,
      statusCode: 200,
    });

    res.json({ deleted: true, id: subId });
  } catch (error) {
    sendSanitizedDbError(res, 'DELETE /webhooks/:id', error);
  }
});

// ============================================================================
// 13. AUDIT LOGS
// ============================================================================
v1Router.get('/audit-logs', requireScope('audit:read'), async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const isAdmin = auth.scopes.includes('users:admin');
    const rawLimit = Number.parseInt(String(req.query['limit'] ?? '40'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 40;

    const rows = isAdmin
      ? await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(limit)
      : await db
          .select()
          .from(auditLogs)
          .where(eq(auditLogs.actorUserId, auth.userId))
          .orderBy(desc(auditLogs.createdAt))
          .limit(limit);

    res.json({ auditLogs: rows, count: rows.length });
  } catch (error) {
    sendSanitizedDbError(res, 'GET /audit-logs', error);
  }
});

// ============================================================================
// 14. DECOUPLED PARTNER INTEGRATION: NO ME LAVO (ZERO SHARED DATABASE)
// ============================================================================
v1Router.get(
  '/partners/no-me-lavo/links',
  requireScope('partner:nomelavo:read'),
  async (req: V1Request, res) => {
    try {
      const auth = req.v1Auth!;
      const rows = await db
        .select()
        .from(externalPartnerLinks)
        .where(
          and(
            eq(externalPartnerLinks.partnerSlug, 'no-me-lavo'),
            eq(externalPartnerLinks.ownerUserId, auth.userId)
          )
        )
        .orderBy(desc(externalPartnerLinks.createdAt));

      res.json({
        partner: 'no-me-lavo',
        isolationModel: 'DECOUPLED_API_ONLY',
        links: rows,
      });
    } catch (error) {
      sendSanitizedDbError(res, 'GET /partners/no-me-lavo/links', error);
    }
  }
);

const noMeLavoLinkSchema = z.object({
  externalCustomerRef: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .regex(/^[A-Za-z0-9_-]+$/, 'Referencia externa inválida.'),
  externalVehicleRef: z
    .string()
    .trim()
    .max(80)
    .regex(/^[A-Za-z0-9_-]*$/, 'Referencia vehicular externa inválida.')
    .optional(),
  plate: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .refine((v) => PLATE_REGEX.test(v), 'Placa colombiana inválida.'),
  consentScopes: z
    .array(z.enum(['mobility.status', 'credential.eligibility', 'wash.benefits']))
    .min(1)
    .default(['mobility.status', 'wash.benefits']),
});

v1Router.post(
  '/partners/no-me-lavo/links',
  requireScope('partner:nomelavo:write'),
  async (req: V1Request, res) => {
    const parsed = noMeLavoLinkSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const auth = req.v1Auth!;
      const [veh] = await db
        .select()
        .from(vehicles)
        .where(and(eq(vehicles.userId, auth.userId), eq(vehicles.plate, parsed.data.plate)))
        .limit(1);

      const [link] = await db
        .insert(externalPartnerLinks)
        .values({
          partnerSlug: 'no-me-lavo',
          ownerUserId: auth.userId,
          vehicleId: veh?.id ?? null,
          externalCustomerRef: parsed.data.externalCustomerRef,
          externalVehicleRef: parsed.data.externalVehicleRef || null,
          plate: parsed.data.plate,
          consentScopes: parsed.data.consentScopes,
          status: 'ACTIVE',
          lastSyncedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            externalPartnerLinks.partnerSlug,
            externalPartnerLinks.ownerUserId,
            externalPartnerLinks.externalCustomerRef,
            externalPartnerLinks.plate,
          ],
          set: {
            vehicleId: veh?.id ?? null,
            externalVehicleRef: parsed.data.externalVehicleRef || null,
            consentScopes: parsed.data.consentScopes,
            status: 'ACTIVE',
            lastSyncedAt: new Date(),
            updatedAt: new Date(),
          },
        })
        .returning();

      await recordAuditLog(req, {
        action: 'NOMELAVO_LINK_UPSERTED',
        resourceType: 'partner_link',
        resourceId: link.id,
        statusCode: 201,
        metadata: {
          partnerSlug: 'no-me-lavo',
          externalCustomerRef: link.externalCustomerRef,
          plate: link.plate,
          consentScopes: link.consentScopes,
        },
      });

      void dispatchTroPassEvent(auth.userId, 'partner.nomelavo.linked', {
        linkId: link.id,
        externalCustomerRef: link.externalCustomerRef,
        externalVehicleRef: link.externalVehicleRef,
        plate: link.plate,
        consentScopes: link.consentScopes,
      });

      res.status(201).json({ link });
    } catch (error) {
      sendSanitizedDbError(res, 'POST /partners/no-me-lavo/links', error);
    }
  }
);

v1Router.delete(
  '/partners/no-me-lavo/links/:id',
  requireScope('partner:nomelavo:write'),
  async (req: V1Request, res) => {
    const linkId = parsePositiveInt(req.params['id'] ?? '');
    if (!linkId) {
      res.status(400).json({ error: 'INVALID_ID', message: 'Identificador inválido.' });
      return;
    }

    try {
      const auth = req.v1Auth!;
      const updated = await db
        .update(externalPartnerLinks)
        .set({ status: 'REVOKED', updatedAt: new Date() })
        .where(
          and(
            eq(externalPartnerLinks.id, linkId),
            eq(externalPartnerLinks.ownerUserId, auth.userId),
            eq(externalPartnerLinks.partnerSlug, 'no-me-lavo')
          )
        )
        .returning();

      if (updated.length === 0) {
        res.status(404).json({ error: 'LINK_NOT_FOUND', message: 'Vínculo no encontrado.' });
        return;
      }

      await recordAuditLog(req, {
        action: 'NOMELAVO_LINK_REVOKED',
        resourceType: 'partner_link',
        resourceId: linkId,
        statusCode: 200,
      });

      res.json({ revoked: true, id: linkId });
    } catch (error) {
      sendSanitizedDbError(res, 'DELETE /partners/no-me-lavo/links/:id', error);
    }
  }
);

// Privacy-minimized partner read endpoint: No PII, no DB sharing, strictly consented mobility state.
v1Router.get(
  '/partners/no-me-lavo/mobility-summary',
  requireScope('partner:nomelavo:read'),
  async (req: V1Request, res) => {
    try {
      const auth = req.v1Auth!;
      const externalCustomerRef =
        typeof req.query['externalCustomerRef'] === 'string'
          ? req.query['externalCustomerRef'].trim()
          : '';

      const conditions = [
        eq(externalPartnerLinks.partnerSlug, 'no-me-lavo'),
        eq(externalPartnerLinks.ownerUserId, auth.userId),
        eq(externalPartnerLinks.status, 'ACTIVE'),
      ];
      if (externalCustomerRef) {
        conditions.push(eq(externalPartnerLinks.externalCustomerRef, externalCustomerRef));
      }

      const [owner] = await db
        .select({ walletBalanceCop: users.walletBalanceCop })
        .from(users)
        .where(eq(users.id, auth.userId))
        .limit(1);

      const links = await db
        .select({
          link: externalPartnerLinks,
          vehicle: vehicles,
          credential: tropassCredentials,
        })
        .from(externalPartnerLinks)
        .leftJoin(vehicles, eq(externalPartnerLinks.vehicleId, vehicles.id))
        .leftJoin(tropassCredentials, eq(tropassCredentials.vehicleId, vehicles.id))
        .where(and(...conditions));

      res.json({
        partner: 'no-me-lavo',
        dataSharingBoundary: 'CONSENTED_API_PROJECTION_NO_PII',
        hasSufficientTollBalance: (owner?.walletBalanceCop ?? 0) >= 15000,
        linkedVehicles: links.map(({ link, vehicle, credential }) => ({
          linkId: link.id,
          externalCustomerRef: link.externalCustomerRef,
          externalVehicleRef: link.externalVehicleRef,
          plate: link.plate,
          consentScopes: link.consentScopes,
          vehicleCategory: vehicle?.category ?? null,
          credentialCode: credential?.credentialCode ?? null,
          credentialStatus: credential?.status ?? 'UNLINKED',
          electronicTollReady: credential?.status === 'ACTIVE',
        })),
      });
    } catch (error) {
      sendSanitizedDbError(res, 'GET /partners/no-me-lavo/mobility-summary', error);
    }
  }
);

const noMeLavoEventSchema = z.object({
  eventId: z.string().trim().min(4).max(100),
  eventType: z.enum(['wash.completed', 'membership.synced', 'loyalty.credit_awarded']),
  externalCustomerRef: z.string().trim().min(3).max(80),
  plate: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .optional(),
  benefitCreditCop: z.number().int().min(0).max(200000).optional().default(0),
  note: z.string().trim().max(240).optional().default(''),
});

v1Router.post(
  '/partners/no-me-lavo/events',
  requireScope('partner:nomelavo:events'),
  async (req: V1Request, res) => {
    const parsed = noMeLavoEventSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const auth = req.v1Auth!;
      const idempotencyKey = `nml_${parsed.data.eventId}`;

      const existingTx = await db
        .select()
        .from(transactions)
        .where(
          and(eq(transactions.userId, auth.userId), eq(transactions.idempotencyKey, idempotencyKey))
        )
        .limit(1);

      if (existingTx.length > 0) {
        res.status(200).json({
          accepted: true,
          idempotentReplay: true,
          eventId: parsed.data.eventId,
          transaction: existingTx[0],
        });
        return;
      }

      const links = await db
        .select()
        .from(externalPartnerLinks)
        .where(
          and(
            eq(externalPartnerLinks.partnerSlug, 'no-me-lavo'),
            eq(externalPartnerLinks.ownerUserId, auth.userId),
            eq(externalPartnerLinks.externalCustomerRef, parsed.data.externalCustomerRef),
            eq(externalPartnerLinks.status, 'ACTIVE')
          )
        )
        .limit(1);

      if (links.length === 0) {
        res.status(404).json({
          error: 'PARTNER_LINK_NOT_FOUND',
          message: 'No existe un vínculo activo con No Me Lavo para esa referencia externa.',
        });
        return;
      }

      const link = links[0];
      const creditCop = parsed.data.benefitCreditCop;
      const referenceCode = generateReferenceCode('NML');

      const result = await db.transaction(async (tx) => {
        let createdTx: typeof transactions.$inferSelect | null = null;
        let balanceAfter: number | null = null;

        if (creditCop > 0) {
          const [updatedUser] = await tx
            .update(users)
            .set({
              walletBalanceCop: sql`${users.walletBalanceCop} + ${creditCop}`,
              updatedAt: new Date(),
            })
            .where(eq(users.id, auth.userId))
            .returning();

          balanceAfter = updatedUser.walletBalanceCop;

          const [insertedTx] = await tx
            .insert(transactions)
            .values({
              userId: auth.userId,
              vehicleId: link.vehicleId,
              type: 'PARTNER_BENEFIT',
              direction: 'CREDIT',
              amountCop: creditCop,
              balanceAfterCop: updatedUser.walletBalanceCop,
              description: `Beneficio aliado No Me Lavo (${parsed.data.eventType})`,
              referenceCode,
              idempotencyKey,
              channel: 'PARTNER_API',
              status: 'POSTED',
              metadata: {
                partnerSlug: 'no-me-lavo',
                externalEventId: parsed.data.eventId,
                externalCustomerRef: parsed.data.externalCustomerRef,
                note: parsed.data.note,
              },
            })
            .returning();
          createdTx = insertedTx;
        }

        await tx.insert(notifications).values({
          userId: auth.userId,
          category: 'PARTNER',
          title: `Evento No Me Lavo: ${parsed.data.eventType}`,
          message:
            creditCop > 0
              ? `Se acreditó un beneficio de $${creditCop.toLocaleString('es-CO')} COP por integración con No Me Lavo (${link.plate}). ${parsed.data.note}`.trim()
              : `Sincronización recibida de No Me Lavo para ${link.plate}. ${parsed.data.note}`.trim(),
        });

        await tx
          .update(externalPartnerLinks)
          .set({ lastSyncedAt: new Date(), updatedAt: new Date() })
          .where(eq(externalPartnerLinks.id, link.id));

        return { transaction: createdTx, walletBalanceCop: balanceAfter };
      });

      await recordAuditLog(req, {
        action: 'NOMELAVO_EVENT_PROCESSED',
        resourceType: 'partner_event',
        resourceId: parsed.data.eventId,
        statusCode: 201,
        metadata: {
          eventType: parsed.data.eventType,
          externalCustomerRef: parsed.data.externalCustomerRef,
          creditCop,
        },
      });

      void dispatchTroPassEvent(auth.userId, 'partner.nomelavo.event_received', {
        eventId: parsed.data.eventId,
        eventType: parsed.data.eventType,
        plate: link.plate,
        benefitCreditCop: creditCop,
      });

      res.status(201).json({
        accepted: true,
        eventId: parsed.data.eventId,
        referenceCode,
        ...result,
      });
    } catch (error) {
      sendSanitizedDbError(res, 'POST /partners/no-me-lavo/events', error);
    }
  }
);
