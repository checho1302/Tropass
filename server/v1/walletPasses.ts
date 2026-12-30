import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import { tropassCredentials, users, vehicles } from '../../src/db/schema.ts';
import { authenticateV1, recordAuditLog, type V1Request } from './auth.ts';

export const walletPassesRouter = Router();

walletPassesRouter.use(authenticateV1);

const passRequestSchema = z.object({
  plate: z
    .string()
    .trim()
    .min(5)
    .max(8)
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '')),
  credentialCode: z.string().trim().min(4).max(40),
  brand: z.string().trim().max(60).optional().default('Vehículo'),
  model: z.string().trim().max(60).optional().default('Registrado'),
  category: z.string().trim().max(10).optional().default('I'),
  walletBalanceCop: z.number().min(0).max(500000000).optional(),
  autoPayEnabled: z.boolean().optional().default(true),
  tagProviderStatus: z.string().trim().max(40).optional().default('NOT_REQUESTED'),
  tagReference: z.string().trim().max(40).nullable().optional(),
  credentialStatus: z.string().trim().max(20).optional().default('ACTIVE'),
});

function formatCopSimple(amount: number): string {
  return `$${Math.round(amount).toLocaleString('es-CO')} COP`;
}

function getIntermediaryStatus(tagProviderStatus: string, credentialStatus: string) {
  const isSuspended = credentialStatus === 'SUSPENDED' || credentialStatus === 'REVOKED';
  const confirmed =
    !isSuspended &&
    (tagProviderStatus === 'CONFIRMED_BY_PROVIDER' || tagProviderStatus === 'LINKED');

  if (isSuspended) {
    return {
      intermediaryConfirmed: false,
      tollPaymentEnabled: false,
      label: 'Servicio suspendido',
      honestyNotice:
        'Credencial suspendida. No habilitada para pagos de peaje hasta reactivación y confirmación del intermediario.',
    };
  }
  if (confirmed) {
    return {
      intermediaryConfirmed: true,
      tollPaymentEnabled: true,
      label: 'Vinculado y confirmado',
      honestyNotice:
        'TAG confirmado por el intermediario autorizado IP/REV. Habilitado para pagos electrónicos en peajes.',
    };
  }
  if (tagProviderStatus === 'PENDING_PROVIDER_CONFIRMATION') {
    return {
      intermediaryConfirmed: false,
      tollPaymentEnabled: false,
      label: 'En validación de intermediario',
      honestyNotice:
        'Pendiente confirmación oficial del intermediario autorizado IP/REV. Aún no habilitado para cobros automáticos en peaje.',
    };
  }
  if (tagProviderStatus === 'REQUESTED') {
    return {
      intermediaryConfirmed: false,
      tollPaymentEnabled: false,
      label: 'TAG solicitado',
      honestyNotice:
        'Solicitud registrada. No habilitado para pagar peajes hasta recibir confirmación del intermediario autorizado.',
    };
  }
  return {
    intermediaryConfirmed: false,
    tollPaymentEnabled: false,
    label: 'Pendiente de vincular',
    honestyNotice:
      'Credencial virtual emitida. Requiere vinculación y confirmación del intermediario autorizado para pagar peajes.',
  };
}

const FALLBACK_PASS_HMAC_KEY = crypto.randomBytes(32).toString('hex');

function computePassAuthToken(uid: string, serialNumber: string): string {
  const secret =
    process.env['APPLE_WALLET_AUTH_SECRET']?.trim() ||
    process.env['TROPASS_JWT_SECRET']?.trim() ||
    FALLBACK_PASS_HMAC_KEY;
  return crypto
    .createHmac('sha256', secret)
    .update(`${uid}:${serialNumber}:apple-pass`)
    .digest('hex')
    .slice(0, 32);
}

function resolveAuthoritativeTagStatus(
  dbTagStatus: string | undefined,
  clientTagStatus: string
): string {
  // Only the authoritative backend record may assert intermediary confirmation.
  if (dbTagStatus) return dbTagStatus;
  if (
    clientTagStatus === 'REQUESTED' ||
    clientTagStatus === 'PENDING_PROVIDER_CONFIRMATION'
  ) {
    return clientTagStatus;
  }
  return 'NOT_REQUESTED';
}

function getWalletIntegrationsConfig() {
  const applePassTypeId = process.env['APPLE_WALLET_PASS_TYPE_ID']?.trim() || '';
  const appleTeamId = process.env['APPLE_WALLET_TEAM_ID']?.trim() || '';
  const appleCertConfigured = Boolean(
    applePassTypeId && appleTeamId && process.env['APPLE_WALLET_SIGNING_CERT_PEM']?.trim()
  );

  const googleIssuerId = process.env['GOOGLE_WALLET_ISSUER_ID']?.trim() || '';
  const googleSaRaw = process.env['GOOGLE_WALLET_SERVICE_ACCOUNT_JSON']?.trim() || '';
  const googleConfigured = Boolean(googleIssuerId && googleSaRaw);

  return {
    apple: {
      configured: appleCertConfigured,
      passTypeIdentifier: applePassTypeId || 'pass.co.tropass.mobility',
      teamIdentifier: appleTeamId || null,
    },
    google: {
      configured: googleConfigured,
      issuerId: googleIssuerId || null,
      serviceAccountRaw: googleSaRaw,
    },
  };
}

function signGoogleWalletJwt(
  serviceAccountJson: string,
  payload: Record<string, unknown>
): string | null {
  try {
    const sa = JSON.parse(serviceAccountJson) as {
      client_email?: string;
      private_key?: string;
    };
    if (!sa.client_email || !sa.private_key) return null;

    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const claims = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        aud: 'google',
        typ: 'savetowallet',
        iat: Math.floor(Date.now() / 1000),
        origins: [process.env['APP_URL'] || 'https://tropass.co'],
        payload,
      })
    ).toString('base64url');

    const signingInput = `${header}.${claims}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    const signature = signer.sign(sa.private_key, 'base64url');
    return `${signingInput}.${signature}`;
  } catch {
    return null;
  }
}

function sendError(res: Response, status: number, error: string, message: string) {
  res.status(status).json({ error, message });
}

// GET /api/v1/wallet-passes/status — integration readiness & live backend sync snapshot
walletPassesRouter.get('/status', async (req: V1Request, res) => {
  try {
    const auth = req.v1Auth!;
    const cfg = getWalletIntegrationsConfig();
    const [userRow] = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
    const credRows = await db
      .select({
        credential: tropassCredentials,
        vehicle: vehicles,
      })
      .from(tropassCredentials)
      .innerJoin(vehicles, eq(tropassCredentials.vehicleId, vehicles.id))
      .where(eq(tropassCredentials.userId, auth.userId));

    res.json({
      syncedAt: new Date().toISOString(),
      backendBalanceCop: userRow?.walletBalanceCop ?? null,
      autoPayEnabled: userRow?.autoPayEnabled ?? true,
      integrations: {
        appleWallet: {
          officialSpec: 'Apple PassKit (pass.json / .pkpass)',
          signingConfigured: cfg.apple.configured,
          passTypeIdentifier: cfg.apple.passTypeIdentifier,
        },
        googleWallet: {
          officialSpec: 'Google Wallet Generic Pass API v1 (RS256 Save JWT)',
          signingConfigured: cfg.google.configured,
        },
      },
      backendCredentials: credRows.map(({ credential, vehicle }) => ({
        plate: vehicle.plate,
        credentialCode: credential.credentialCode,
        status: credential.status,
        tagProviderStatus: credential.tagProviderStatus,
        tagReference: credential.tagReference,
        ...getIntermediaryStatus(credential.tagProviderStatus, credential.status),
      })),
    });
  } catch (error) {
    console.error('[WalletPasses] status error:', error);
    sendError(res, 500, 'SYNC_ERROR', 'No se pudo sincronizar el estado de pases digitales.');
  }
});

// POST /api/v1/wallet-passes/apple — Official Apple Wallet PassKit pass.json payload
walletPassesRouter.post('/apple', async (req: V1Request, res) => {
  const parsed = passRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', 'Datos de credencial inválidos para Apple Wallet.');
    return;
  }

  try {
    const auth = req.v1Auth!;
    const data = parsed.data;
    const cfg = getWalletIntegrationsConfig();

    // Check PostgreSQL for authoritative balance & intermediary confirmation if present
    const [userRow] = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
    const [dbCred] = await db
      .select()
      .from(tropassCredentials)
      .where(
        and(
          eq(tropassCredentials.userId, auth.userId),
          eq(tropassCredentials.plate, data.plate)
        )
      )
      .limit(1);

    const effectiveBalance =
      data.walletBalanceCop !== undefined
        ? data.walletBalanceCop
        : userRow?.walletBalanceCop ?? 0;
    const effectiveTagStatus = resolveAuthoritativeTagStatus(
      dbCred?.tagProviderStatus,
      data.tagProviderStatus
    );
    const effectiveCredStatus = dbCred?.status || data.credentialStatus;
    const intermediary = getIntermediaryStatus(effectiveTagStatus, effectiveCredStatus);

    const appUrl = (process.env['APP_URL'] || 'https://tropass.co').replace(/\/+$/, '');
    const serialNumber = `${data.credentialCode}-${data.plate}`;
    const authToken = computePassAuthToken(auth.uid, serialNumber);

    const passJson = {
      formatVersion: 1,
      passTypeIdentifier: cfg.apple.passTypeIdentifier,
      serialNumber,
      teamIdentifier: cfg.apple.teamIdentifier || 'CONFIGURE_APPLE_TEAM_ID',
      organizationName: 'TroPass Colombia',
      description: `Credencial Digital TroPass · ${data.plate}`,
      logoText: 'TroPass',
      foregroundColor: 'rgb(255, 255, 255)',
      backgroundColor: 'rgb(22, 39, 56)',
      labelColor: 'rgb(163, 184, 204)',
      webServiceURL: `${appUrl}/api/v1/wallet-passes`,
      authenticationToken: authToken,
      barcodes: [
        {
          format: 'PKBarcodeFormatQR',
          message: JSON.stringify({
            issuer: 'TroPass-CO',
            credentialCode: data.credentialCode,
            plate: data.plate,
            intermediaryConfirmed: intermediary.intermediaryConfirmed,
          }),
          messageEncoding: 'iso-8859-1',
          altText: `${data.credentialCode} · ${data.plate}`,
        },
      ],
      generic: {
        headerFields: [
          {
            key: 'plate',
            label: 'PLACA',
            value: data.plate,
          },
        ],
        primaryFields: [
          {
            key: 'balance',
            label: 'SALDO DISPONIBLE',
            value: formatCopSimple(effectiveBalance),
          },
        ],
        secondaryFields: [
          {
            key: 'linkStatus',
            label: 'VINCULACIÓN',
            value: intermediary.label,
          },
          {
            key: 'autoPay',
            label: 'PAGO AUTOMÁTICO',
            value: data.autoPayEnabled ? 'Activo' : 'Pausado',
          },
        ],
        auxiliaryFields: [
          {
            key: 'vehicle',
            label: 'VEHÍCULO',
            value: `${data.brand} ${data.model}`.trim(),
          },
          {
            key: 'category',
            label: 'CATEGORÍA',
            value: `Cat. ${data.category}`,
          },
        ],
        backFields: [
          {
            key: 'credentialId',
            label: 'Identificador único TroPass',
            value: data.credentialCode,
          },
          {
            key: 'intermediaryNotice',
            label: 'Estado de habilitación en peajes',
            value: intermediary.honestyNotice,
          },
          {
            key: 'tagReference',
            label: 'TAG físico autorizado',
            value: dbCred?.tagReference || data.tagReference || 'Pendiente de asignación',
          },
        ],
      },
    };

    await recordAuditLog(req, {
      action: 'APPLE_WALLET_PASS_PREPARED',
      resourceType: 'wallet_pass',
      resourceId: serialNumber,
      statusCode: 200,
      metadata: {
        plate: data.plate,
        signingConfigured: cfg.apple.configured,
        intermediaryConfirmed: intermediary.intermediaryConfirmed,
      },
    });

    res.json({
      provider: 'APPLE_WALLET',
      signingConfigured: cfg.apple.configured,
      mode: cfg.apple.configured ? 'SIGNED_PKPASS_READY' : 'PASSKIT_SPEC_READY',
      serialNumber,
      intermediary,
      passJson,
      setupRequirements: cfg.apple.configured
        ? null
        : 'Para distribuir el archivo .pkpass firmado directamente en iOS Wallet, configura APPLE_WALLET_PASS_TYPE_ID, APPLE_WALLET_TEAM_ID y APPLE_WALLET_SIGNING_CERT_PEM en las variables del servidor.',
    });
  } catch (error) {
    console.error('[WalletPasses] apple error:', error);
    sendError(res, 500, 'APPLE_WALLET_ERROR', 'No se pudo preparar la credencial para Apple Wallet.');
  }
});

// POST /api/v1/wallet-passes/google — Official Google Wallet Generic Pass JWT / Payload
walletPassesRouter.post('/google', async (req: V1Request, res) => {
  const parsed = passRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', 'Datos de credencial inválidos para Google Wallet.');
    return;
  }

  try {
    const auth = req.v1Auth!;
    const data = parsed.data;
    const cfg = getWalletIntegrationsConfig();

    const [userRow] = await db.select().from(users).where(eq(users.id, auth.userId)).limit(1);
    const [dbCred] = await db
      .select()
      .from(tropassCredentials)
      .where(
        and(
          eq(tropassCredentials.userId, auth.userId),
          eq(tropassCredentials.plate, data.plate)
        )
      )
      .limit(1);

    const effectiveBalance =
      data.walletBalanceCop !== undefined
        ? data.walletBalanceCop
        : userRow?.walletBalanceCop ?? 0;
    const effectiveTagStatus = resolveAuthoritativeTagStatus(
      dbCred?.tagProviderStatus,
      data.tagProviderStatus
    );
    const effectiveCredStatus = dbCred?.status || data.credentialStatus;
    const intermediary = getIntermediaryStatus(effectiveTagStatus, effectiveCredStatus);

    const issuerId = cfg.google.issuerId || 'ISSUER_ID_PENDIENTE';
    const classId = `${issuerId}.tropass_vehicle_credential_v1`;
    const safeObjectSuffix = `${data.credentialCode}_${data.plate}`.replace(/[^A-Za-z0-9_.-]/g, '_');
    const objectId = `${issuerId}.${safeObjectSuffix}`;

    const genericObject = {
      id: objectId,
      classId,
      genericType: 'GENERIC_TYPE_UNSPECIFIED',
      hexBackgroundColor: '#162738',
      cardTitle: {
        defaultValue: { language: 'es-CO', value: 'TroPass' },
      },
      subheader: {
        defaultValue: {
          language: 'es-CO',
          value: `${data.brand} ${data.model} · Cat. ${data.category}`,
        },
      },
      header: {
        defaultValue: { language: 'es-CO', value: data.plate },
      },
      barcode: {
        type: 'QR_CODE',
        value: JSON.stringify({
          issuer: 'TroPass-CO',
          credentialCode: data.credentialCode,
          plate: data.plate,
          intermediaryConfirmed: intermediary.intermediaryConfirmed,
        }),
        alternateText: data.credentialCode,
      },
      textModulesData: [
        {
          id: 'balance',
          header: 'SALDO DISPONIBLE',
          body: formatCopSimple(effectiveBalance),
        },
        {
          id: 'linkage',
          header: 'VINCULACIÓN',
          body: intermediary.label,
        },
        {
          id: 'autopay',
          header: 'PAGO AUTOMÁTICO',
          body: data.autoPayEnabled ? 'Activo' : 'Pausado',
        },
        {
          id: 'notice',
          header: 'VALIDACIÓN INTERMEDIARIO',
          body: intermediary.honestyNotice,
        },
      ],
    };

    const signedJwt = cfg.google.configured
      ? signGoogleWalletJwt(cfg.google.serviceAccountRaw, { genericObjects: [genericObject] })
      : null;

    const saveUrl = signedJwt ? `https://pay.google.com/gp/v/save/${signedJwt}` : null;

    await recordAuditLog(req, {
      action: 'GOOGLE_WALLET_PASS_PREPARED',
      resourceType: 'wallet_pass',
      resourceId: objectId,
      statusCode: 200,
      metadata: {
        plate: data.plate,
        signingConfigured: Boolean(saveUrl),
        intermediaryConfirmed: intermediary.intermediaryConfirmed,
      },
    });

    res.json({
      provider: 'GOOGLE_WALLET',
      signingConfigured: Boolean(saveUrl),
      mode: saveUrl ? 'OFFICIAL_SAVE_URL_READY' : 'GOOGLE_WALLET_SPEC_READY',
      objectId,
      saveUrl,
      intermediary,
      genericObject,
      setupRequirements: saveUrl
        ? null
        : 'Para abrir el enlace directo de Google Wallet, configura GOOGLE_WALLET_ISSUER_ID y GOOGLE_WALLET_SERVICE_ACCOUNT_JSON en las variables del servidor.',
    });
  } catch (error) {
    console.error('[WalletPasses] google error:', error);
    sendError(
      res,
      500,
      'GOOGLE_WALLET_ERROR',
      'No se pudo preparar la credencial para Google Wallet.'
    );
  }
});
