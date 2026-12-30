import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { db } from '../../src/db/index.ts';
import {
  adminFinancialRecords,
  adminProviders,
  adminReconciliations,
  auditLogs,
  notifications,
  supportTickets,
  transactions,
  tropassCredentials,
  users,
  vehicles,
} from '../../src/db/schema.ts';
import { generateReferenceCode } from '../v1/crypto.ts';
import {
  ADMIN_ROLE_MATRIX,
  ALL_USER_ROLES,
  authenticateAdmin,
  recordAdminAudit,
  requireAdminPermission,
  type AdminRequest,
} from './rbac.ts';

export const adminRouter = Router();

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function sendValidationError(res: Response, parsed: z.ZodSafeParseError<unknown>) {
  res.status(400).json({
    error: 'VALIDATION_ERROR',
    message: 'Verifica los datos enviados antes de guardar.',
    issues: parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
  });
}

function sendSanitizedError(res: Response, context: string, error: unknown) {
  console.error(`[TroPass Admin API] ${context}:`, error);
  res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: 'No se pudo completar la operación administrativa.',
  });
}

adminRouter.use(authenticateAdmin);

// ============================================================================
// 1. ADMIN SESSION & RBAC MATRIX
// ============================================================================
adminRouter.get('/me', (req: AdminRequest, res) => {
  const auth = req.adminAuth!;
  res.json({
    admin: {
      userId: auth.userId,
      uid: auth.uid,
      email: auth.email,
      fullName: auth.fullName,
      role: auth.role,
      roleLabel: ADMIN_ROLE_MATRIX[auth.role].label,
      permissions: auth.permissions,
    },
    roleMatrix: Object.values(ADMIN_ROLE_MATRIX),
  });
});

// ============================================================================
// 2. EXECUTIVE ANALYTICS (DAILY, MONTHLY, ANNUAL)
// ============================================================================
const MONTH_LABELS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function formatBucketLabel(key: string, granularity: 'daily' | 'monthly' | 'annual'): string {
  if (granularity === 'annual') return key;
  if (granularity === 'monthly') {
    const [year, month] = key.split('-');
    const idx = Number.parseInt(month || '1', 10) - 1;
    return `${MONTH_LABELS[idx] || month} ${year?.slice(-2) || ''}`.trim();
  }
  const [, month, day] = key.split('-');
  const idx = Number.parseInt(month || '1', 10) - 1;
  return `${day} ${MONTH_LABELS[idx] || month}`;
}

adminRouter.get(
  '/analytics',
  requireAdminPermission('admin:analytics:read'),
  async (req: AdminRequest, res) => {
    const rawGranularity = String(req.query['granularity'] || 'monthly');
    const granularity: 'daily' | 'monthly' | 'annual' =
      rawGranularity === 'daily' || rawGranularity === 'annual' ? rawGranularity : 'monthly';

    try {
      const [
        allFin,
        allTx,
        userCountRows,
        vehicleCountRows,
        tagCountRows,
        pendingReconRows,
        openTicketRows,
      ] = await Promise.all([
        db.select().from(adminFinancialRecords).orderBy(adminFinancialRecords.entryDate),
        db
          .select({
            id: transactions.id,
            type: transactions.type,
            direction: transactions.direction,
            amountCop: transactions.amountCop,
            createdAt: transactions.createdAt,
            userId: transactions.userId,
          })
          .from(transactions),
        db.select({ count: sql<number>`count(*)::int` }).from(users),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(vehicles)
          .where(eq(vehicles.status, 'ACTIVE')),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(tropassCredentials)
          .where(eq(tropassCredentials.tagProviderStatus, 'LINKED')),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(adminReconciliations)
          .where(or(eq(adminReconciliations.status, 'PENDING'), eq(adminReconciliations.status, 'DISCREPANCY'))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(supportTickets)
          .where(or(eq(supportTickets.status, 'OPEN'), eq(supportTickets.status, 'IN_PROGRESS'))),
      ]);

      type BucketAgg = {
        periodKey: string;
        volumeCop: number;
        revenueCop: number;
        costsCop: number;
        activeUsers: number;
        txCount: number;
      };

      const buckets = new Map<string, BucketAgg>();
      const revenueByCategory = new Map<string, number>();
      const costsByCategory = new Map<string, number>();

      const getPeriodKey = (isoDate: string): string => {
        if (granularity === 'annual') return isoDate.slice(0, 4);
        if (granularity === 'monthly') return isoDate.slice(0, 7);
        return isoDate.slice(0, 10);
      };

      const includeInGranularityWindow = (isoDate: string): boolean => {
        if (granularity === 'annual') return true;
        if (granularity === 'monthly') return isoDate >= '2026-01-01';
        return isoDate >= '2026-12-01';
      };

      const ensureBucket = (periodKey: string): BucketAgg => {
        let b = buckets.get(periodKey);
        if (!b) {
          b = { periodKey, volumeCop: 0, revenueCop: 0, costsCop: 0, activeUsers: 0, txCount: 0 };
          buckets.set(periodKey, b);
        }
        return b;
      };

      // 1. Fold persisted financial records (commissions, fees, operational costs)
      for (const rec of allFin) {
        if (!includeInGranularityWindow(rec.entryDate)) continue;
        const key = getPeriodKey(rec.entryDate);
        const bucket = ensureBucket(key);
        bucket.volumeCop += rec.grossVolumeCop;
        bucket.txCount += rec.txCountSnapshot;
        bucket.activeUsers = Math.max(bucket.activeUsers, rec.activeUsersSnapshot);

        if (rec.direction === 'REVENUE') {
          bucket.revenueCop += rec.amountCop;
          revenueByCategory.set(
            rec.category,
            (revenueByCategory.get(rec.category) ?? 0) + rec.amountCop
          );
        } else {
          bucket.costsCop += rec.amountCop;
          costsByCategory.set(rec.category, (costsByCategory.get(rec.category) ?? 0) + rec.amountCop);
        }
      }

      // 2. Fold live platform transactions (automatic real-time inclusion of new toll charges & recharges)
      const liveActiveUsersByBucket = new Map<string, Set<number>>();
      for (const tx of allTx) {
        const isoDate = tx.createdAt.toISOString().slice(0, 10);
        if (!includeInGranularityWindow(isoDate)) continue;
        const key = getPeriodKey(isoDate);
        const bucket = ensureBucket(key);
        bucket.volumeCop += tx.amountCop;
        bucket.txCount += 1;

        let uSet = liveActiveUsersByBucket.get(key);
        if (!uSet) {
          uSet = new Set<number>();
          liveActiveUsersByBucket.set(key, uSet);
        }
        uSet.add(tx.userId);

        // Estimate TroPass take-rate commission (2.5% on tolls, 1.5% on recharges)
        if (tx.type === 'TOLL_CHARGE') {
          const fee = Math.round(tx.amountCop * 0.025);
          bucket.revenueCop += fee;
          revenueByCategory.set(
            'TOLL_COMMISSION',
            (revenueByCategory.get('TOLL_COMMISSION') ?? 0) + fee
          );
        } else if (tx.type === 'RECHARGE') {
          const fee = Math.round(tx.amountCop * 0.015);
          bucket.revenueCop += fee;
          revenueByCategory.set(
            'RECHARGE_FEE',
            (revenueByCategory.get('RECHARGE_FEE') ?? 0) + fee
          );
        }
      }

      for (const [key, userSet] of liveActiveUsersByBucket.entries()) {
        const bucket = buckets.get(key);
        if (bucket) {
          bucket.activeUsers = Math.max(bucket.activeUsers, userSet.size);
        }
      }

      const sortedSeries = Array.from(buckets.values())
        .sort((a, b) => a.periodKey.localeCompare(b.periodKey))
        .map((b) => {
          const profitCop = b.revenueCop - b.costsCop;
          const marginPct = b.revenueCop > 0 ? Number(((profitCop / b.revenueCop) * 100).toFixed(1)) : 0;
          return {
            periodKey: b.periodKey,
            label: formatBucketLabel(b.periodKey, granularity),
            activeUsers: b.activeUsers,
            volumeCop: b.volumeCop,
            revenueCop: b.revenueCop,
            costsCop: b.costsCop,
            profitCop,
            marginPct,
            txCount: b.txCount,
          };
        });

      const transactedVolumeCop = sortedSeries.reduce((sum, s) => sum + s.volumeCop, 0);
      const ownRevenueCop = sortedSeries.reduce((sum, s) => sum + s.revenueCop, 0);
      const totalCostsCop = sortedSeries.reduce((sum, s) => sum + s.costsCop, 0);
      const netProfitCop = ownRevenueCop - totalCostsCop;
      const totalTransactions = sortedSeries.reduce((sum, s) => sum + s.txCount, 0);
      const peakActiveUsers = sortedSeries.reduce(
        (max, s) => Math.max(max, s.activeUsers),
        userCountRows[0]?.count ?? 0
      );

      const commissionsCop =
        (revenueByCategory.get('TOLL_COMMISSION') ?? 0) +
        (revenueByCategory.get('RECHARGE_FEE') ?? 0);

      res.json({
        granularity,
        kpis: {
          activeUsers: peakActiveUsers,
          registeredUsers: userCountRows[0]?.count ?? 0,
          activeVehicles: vehicleCountRows[0]?.count ?? 0,
          linkedTags: tagCountRows[0]?.count ?? 0,
          transactedVolumeCop,
          ownRevenueCop,
          commissionsCop,
          totalCostsCop,
          netProfitCop,
          profitMarginPct:
            ownRevenueCop > 0 ? Number(((netProfitCop / ownRevenueCop) * 100).toFixed(1)) : 0,
          takeRatePct:
            transactedVolumeCop > 0
              ? Number(((ownRevenueCop / transactedVolumeCop) * 100).toFixed(2))
              : 0,
          totalTransactions,
          pendingReconciliations: pendingReconRows[0]?.count ?? 0,
          openSupportTickets: openTicketRows[0]?.count ?? 0,
        },
        series: sortedSeries,
        revenueBreakdown: Array.from(revenueByCategory.entries()).map(([category, amountCop]) => ({
          category,
          amountCop,
        })),
        costBreakdown: Array.from(costsByCategory.entries()).map(([category, amountCop]) => ({
          category,
          amountCop,
        })),
      });
    } catch (error) {
      sendSanitizedError(res, 'GET /analytics', error);
    }
  }
);

// ============================================================================
// 3. USERS & ROLE MANAGEMENT
// ============================================================================
adminRouter.get('/users', requireAdminPermission('admin:users:read'), async (req: AdminRequest, res) => {
  try {
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
    const roleFilter = typeof req.query['role'] === 'string' ? req.query['role'].trim() : '';

    const conditions = [];
    if (roleFilter && roleFilter !== 'ALL') {
      conditions.push(eq(users.role, roleFilter));
    }
    if (q) {
      const search = or(
        ilike(users.email, `%${q}%`),
        ilike(users.fullName, `%${q}%`),
        ilike(users.city, `%${q}%`)
      );
      if (search) conditions.push(search);
    }

    const userRows =
      conditions.length > 0
        ? await db
            .select()
            .from(users)
            .where(and(...conditions))
            .orderBy(desc(users.createdAt))
            .limit(100)
        : await db.select().from(users).orderBy(desc(users.createdAt)).limit(100);

    const vehCounts = await db
      .select({
        userId: vehicles.userId,
        count: sql<number>`count(*)::int`,
      })
      .from(vehicles)
      .groupBy(vehicles.userId);
    const vehMap = new Map(vehCounts.map((v) => [v.userId, v.count]));

    res.json({
      users: userRows.map((u) => ({
        id: u.id,
        uid: u.uid,
        email: u.email,
        fullName: u.fullName,
        role: u.role === 'admin' ? 'super_admin' : u.role,
        city: u.city,
        phone: u.phone,
        walletBalanceCop: u.walletBalanceCop,
        autoPayEnabled: u.autoPayEnabled,
        vehicleCount: vehMap.get(u.id) ?? 0,
        createdAt: u.createdAt,
      })),
    });
  } catch (error) {
    sendSanitizedError(res, 'GET /users', error);
  }
});

const updateUserRoleSchema = z.object({
  role: z.enum(ALL_USER_ROLES),
});

adminRouter.patch(
  '/users/:id/role',
  requireAdminPermission('admin:roles:manage'),
  async (req: AdminRequest, res) => {
    const targetId = parsePositiveInt(req.params['id'] ?? '');
    if (!targetId) {
      res.status(400).json({ error: 'INVALID_ID', message: 'ID de usuario inválido.' });
      return;
    }

    const parsed = updateUserRoleSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const [target] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
      if (!target) {
        res.status(404).json({ error: 'USER_NOT_FOUND', message: 'Usuario no encontrado.' });
        return;
      }

      // Guard: never demote the last super_admin
      const isTargetSuperAdmin = target.role === 'super_admin' || target.role === 'admin';
      if (isTargetSuperAdmin && parsed.data.role !== 'super_admin') {
        const superAdmins = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(or(eq(users.role, 'super_admin'), eq(users.role, 'admin')));
        if ((superAdmins[0]?.count ?? 0) <= 1) {
          res.status(409).json({
            error: 'LAST_SUPER_ADMIN',
            message: 'Debe permanecer al menos un Super Administrador activo en la plataforma.',
          });
          return;
        }
      }

      const [updated] = await db
        .update(users)
        .set({ role: parsed.data.role, updatedAt: new Date() })
        .where(eq(users.id, targetId))
        .returning();

      await recordAdminAudit(req, {
        action: 'ADMIN_USER_ROLE_CHANGED',
        resourceType: 'user',
        resourceId: targetId,
        statusCode: 200,
        metadata: {
          targetEmail: target.email,
          previousRole: target.role,
          newRole: parsed.data.role,
        },
      });

      res.json({ user: updated });
    } catch (error) {
      sendSanitizedError(res, 'PATCH /users/:id/role', error);
    }
  }
);

// ============================================================================
// 4. VEHICLES & TAG MANAGEMENT
// ============================================================================
adminRouter.get(
  '/vehicles',
  requireAdminPermission('admin:vehicles:read'),
  async (req: AdminRequest, res) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
      const rows = await db
        .select({
          vehicle: vehicles,
          ownerEmail: users.email,
          ownerName: users.fullName,
          credential: tropassCredentials,
        })
        .from(vehicles)
        .innerJoin(users, eq(vehicles.userId, users.id))
        .leftJoin(tropassCredentials, eq(tropassCredentials.vehicleId, vehicles.id))
        .where(
          q
            ? or(
                ilike(vehicles.plate, `%${q}%`),
                ilike(users.email, `%${q}%`),
                ilike(tropassCredentials.credentialCode, `%${q}%`),
                ilike(tropassCredentials.tagReference, `%${q}%`)
              )
            : undefined
        )
        .orderBy(desc(vehicles.createdAt))
        .limit(100);

      res.json({
        vehicles: rows.map((r) => ({
          ...r.vehicle,
          ownerEmail: r.ownerEmail,
          ownerName: r.ownerName,
          credential: r.credential ?? null,
        })),
      });
    } catch (error) {
      sendSanitizedError(res, 'GET /vehicles', error);
    }
  }
);

const patchAdminVehicleSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'RETIRED']),
});

adminRouter.patch(
  '/vehicles/:id',
  requireAdminPermission('admin:vehicles:write'),
  async (req: AdminRequest, res) => {
    const vehicleId = parsePositiveInt(req.params['id'] ?? '');
    if (!vehicleId) {
      res.status(400).json({ error: 'INVALID_ID', message: 'ID inválido.' });
      return;
    }

    const parsed = patchAdminVehicleSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const [updated] = await db
        .update(vehicles)
        .set({ status: parsed.data.status, updatedAt: new Date() })
        .where(eq(vehicles.id, vehicleId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Vehículo no encontrado.' });
        return;
      }

      await recordAdminAudit(req, {
        action: 'ADMIN_VEHICLE_STATUS_UPDATED',
        resourceType: 'vehicle',
        resourceId: vehicleId,
        statusCode: 200,
        metadata: { plate: updated.plate, status: updated.status },
      });

      res.json({ vehicle: updated });
    } catch (error) {
      sendSanitizedError(res, 'PATCH /vehicles/:id', error);
    }
  }
);

const patchAdminTagSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'REVOKED']).optional(),
  tagReference: z
    .string()
    .trim()
    .max(40)
    .regex(/^[A-Za-z0-9-]*$/, 'Formato de serial TAG inválido.')
    .nullable()
    .optional(),
  tagProviderStatus: z
    .enum(['NOT_REQUESTED', 'REQUESTED', 'PENDING_PROVIDER_CONFIRMATION', 'LINKED', 'SUSPENDED'])
    .optional(),
  alprOptIn: z.boolean().optional(),
});

adminRouter.patch(
  '/tags/:credentialId',
  requireAdminPermission('admin:tags:manage'),
  async (req: AdminRequest, res) => {
    const credId = parsePositiveInt(req.params['credentialId'] ?? '');
    if (!credId) {
      res.status(400).json({ error: 'INVALID_ID', message: 'ID de credencial inválido.' });
      return;
    }

    const parsed = patchAdminTagSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const [existing] = await db
        .select()
        .from(tropassCredentials)
        .where(eq(tropassCredentials.id, credId))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Credencial/TAG no encontrado.' });
        return;
      }

      const [updated] = await db
        .update(tropassCredentials)
        .set({
          status: parsed.data.status ?? existing.status,
          tagReference:
            parsed.data.tagReference !== undefined
              ? parsed.data.tagReference || null
              : existing.tagReference,
          tagProviderStatus: parsed.data.tagProviderStatus ?? existing.tagProviderStatus,
          alprOptIn: parsed.data.alprOptIn !== undefined ? parsed.data.alprOptIn : existing.alprOptIn,
          updatedAt: new Date(),
        })
        .where(eq(tropassCredentials.id, credId))
        .returning();

      await recordAdminAudit(req, {
        action: 'ADMIN_TAG_UPDATED',
        resourceType: 'credential',
        resourceId: credId,
        statusCode: 200,
        metadata: {
          plate: updated.plate,
          tagReference: updated.tagReference,
          tagProviderStatus: updated.tagProviderStatus,
          status: updated.status,
        },
      });

      res.json({ credential: updated });
    } catch (error) {
      sendSanitizedError(res, 'PATCH /tags/:credentialId', error);
    }
  }
);

// ============================================================================
// 5. TRANSACTIONS & CONTROLLED REFUNDS
// ============================================================================
adminRouter.get(
  '/transactions',
  requireAdminPermission('admin:transactions:read'),
  async (req: AdminRequest, res) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
      const type = typeof req.query['type'] === 'string' ? req.query['type'].trim() : '';

      const conditions = [];
      if (type && type !== 'ALL') {
        conditions.push(eq(transactions.type, type));
      }
      if (q) {
        const search = or(
          ilike(transactions.referenceCode, `%${q}%`),
          ilike(transactions.description, `%${q}%`),
          ilike(users.email, `%${q}%`)
        );
        if (search) conditions.push(search);
      }

      const rows = await db
        .select({
          tx: transactions,
          userEmail: users.email,
          plate: vehicles.plate,
        })
        .from(transactions)
        .innerJoin(users, eq(transactions.userId, users.id))
        .leftJoin(vehicles, eq(transactions.vehicleId, vehicles.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(transactions.createdAt))
        .limit(100);

      res.json({
        transactions: rows.map((r) => ({
          ...r.tx,
          userEmail: r.userEmail,
          plate: r.plate ?? '',
        })),
      });
    } catch (error) {
      sendSanitizedError(res, 'GET /transactions', error);
    }
  }
);

adminRouter.post(
  '/transactions/:id/refund',
  requireAdminPermission('admin:transactions:refund'),
  async (req: AdminRequest, res) => {
    const txId = parsePositiveInt(req.params['id'] ?? '');
    if (!txId) {
      res.status(400).json({ error: 'INVALID_ID', message: 'ID de transacción inválido.' });
      return;
    }

    try {
      const [orig] = await db.select().from(transactions).where(eq(transactions.id, txId)).limit(1);
      if (!orig) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Transacción no encontrada.' });
        return;
      }
      if (orig.direction !== 'DEBIT' || orig.status === 'REVERSED') {
        res.status(409).json({
          error: 'REFUND_NOT_ELIGIBLE',
          message: 'Solo se pueden reembolsar débitos activos no revertidos.',
        });
        return;
      }

      const refundRef = generateReferenceCode('REF');
      const result = await db.transaction(async (tx) => {
        await tx
          .update(transactions)
          .set({ status: 'REVERSED' })
          .where(eq(transactions.id, orig.id));

        const [updatedUser] = await tx
          .update(users)
          .set({
            walletBalanceCop: sql`${users.walletBalanceCop} + ${orig.amountCop}`,
            updatedAt: new Date(),
          })
          .where(eq(users.id, orig.userId))
          .returning();

        const [refundTx] = await tx
          .insert(transactions)
          .values({
            userId: orig.userId,
            vehicleId: orig.vehicleId,
            tollId: orig.tollId,
            type: 'REFUND',
            direction: 'CREDIT',
            amountCop: orig.amountCop,
            balanceAfterCop: updatedUser.walletBalanceCop,
            description: `Devolución administrativa ref. ${orig.referenceCode}`,
            referenceCode: refundRef,
            channel: 'API_V1',
            status: 'POSTED',
            metadata: { originalTransactionId: orig.id, originalRef: orig.referenceCode },
          })
          .returning();

        await tx.insert(notifications).values({
          userId: orig.userId,
          category: 'WALLET',
          title: 'Reembolso acreditado en tu billetera',
          message: `Se devolvieron $${orig.amountCop.toLocaleString('es-CO')} COP correspondientes a ${orig.referenceCode}.`,
        });

        return refundTx;
      });

      await recordAdminAudit(req, {
        action: 'ADMIN_TRANSACTION_REFUNDED',
        resourceType: 'transaction',
        resourceId: orig.id,
        statusCode: 201,
        metadata: { refundRef, amountCop: orig.amountCop },
      });

      res.status(201).json({ refundTransaction: result });
    } catch (error) {
      sendSanitizedError(res, 'POST /transactions/:id/refund', error);
    }
  }
);

// ============================================================================
// 6. REVENUE, COMMISSIONS & COSTS LEDGER
// ============================================================================
adminRouter.get(
  '/finance',
  requireAdminPermission('admin:finance:read'),
  async (_req: AdminRequest, res) => {
    try {
      const rows = await db
        .select({
          record: adminFinancialRecords,
          providerName: adminProviders.name,
        })
        .from(adminFinancialRecords)
        .leftJoin(adminProviders, eq(adminFinancialRecords.providerId, adminProviders.id))
        .orderBy(desc(adminFinancialRecords.entryDate), desc(adminFinancialRecords.id))
        .limit(120);

      res.json({
        records: rows.map((r) => ({
          ...r.record,
          providerName: r.providerName ?? 'Operación interna TroPass',
        })),
      });
    } catch (error) {
      sendSanitizedError(res, 'GET /finance', error);
    }
  }
);

const createFinanceSchema = z.object({
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (YYYY-MM-DD).'),
  direction: z.enum(['REVENUE', 'COST']),
  category: z.enum([
    'TOLL_COMMISSION',
    'RECHARGE_FEE',
    'TAG_MARGIN',
    'SUBSCRIPTION',
    'GATEWAY_COST',
    'IPREV_CLEARING_COST',
    'TAG_PROCUREMENT_COST',
    'INFRA_COST',
    'SUPPORT_OPS_COST',
  ]),
  providerId: z.number().int().positive().nullable().optional(),
  grossVolumeCop: z.number().int().min(0).max(50000000000).default(0),
  amountCop: z.number().int().min(1000).max(10000000000),
  description: z.string().trim().min(4).max(200),
});

adminRouter.post(
  '/finance',
  requireAdminPermission('admin:finance:write'),
  async (req: AdminRequest, res) => {
    const parsed = createFinanceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const referenceCode = generateReferenceCode('FIN');
      const [created] = await db
        .insert(adminFinancialRecords)
        .values({
          ...parsed.data,
          providerId: parsed.data.providerId ?? null,
          referenceCode,
        })
        .returning();

      await recordAdminAudit(req, {
        action: 'ADMIN_FINANCIAL_RECORD_CREATED',
        resourceType: 'financial_record',
        resourceId: created.id,
        statusCode: 201,
        metadata: {
          direction: created.direction,
          category: created.category,
          amountCop: created.amountCop,
        },
      });

      res.status(201).json({ record: created });
    } catch (error) {
      sendSanitizedError(res, 'POST /finance', error);
    }
  }
);

// ============================================================================
// 7. RECONCILIATIONS
// ============================================================================
adminRouter.get(
  '/reconciliations',
  requireAdminPermission('admin:reconciliations:read'),
  async (_req: AdminRequest, res) => {
    try {
      const rows = await db
        .select({
          reconciliation: adminReconciliations,
          providerName: adminProviders.name,
          providerCode: adminProviders.code,
          commissionRateBps: adminProviders.commissionRateBps,
        })
        .from(adminReconciliations)
        .innerJoin(adminProviders, eq(adminReconciliations.providerId, adminProviders.id))
        .orderBy(desc(adminReconciliations.createdAt));

      res.json({
        reconciliations: rows.map((r) => ({
          ...r.reconciliation,
          providerName: r.providerName,
          providerCode: r.providerCode,
          commissionRateBps: r.commissionRateBps,
        })),
      });
    } catch (error) {
      sendSanitizedError(res, 'GET /reconciliations', error);
    }
  }
);

const createReconSchema = z.object({
  providerId: z.number().int().positive(),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expectedVolumeCop: z.number().int().min(0).max(50000000000),
  reportedVolumeCop: z.number().int().min(0).max(50000000000),
  transactionCount: z.number().int().min(0).max(10000000),
  notes: z.string().trim().max(400).optional().default(''),
});

adminRouter.post(
  '/reconciliations',
  requireAdminPermission('admin:reconciliations:write'),
  async (req: AdminRequest, res) => {
    const parsed = createReconSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const [prov] = await db
        .select()
        .from(adminProviders)
        .where(eq(adminProviders.id, parsed.data.providerId))
        .limit(1);

      if (!prov) {
        res.status(404).json({ error: 'PROVIDER_NOT_FOUND', message: 'Proveedor no encontrado.' });
        return;
      }

      const discrepancyCop = Math.abs(parsed.data.reportedVolumeCop - parsed.data.expectedVolumeCop);
      const commissionCop = Math.round(
        (parsed.data.expectedVolumeCop * prov.commissionRateBps) / 10000
      );
      const netSettlementCop = Math.max(0, parsed.data.expectedVolumeCop - commissionCop);
      const status = discrepancyCop === 0 ? 'MATCHED' : 'DISCREPANCY';
      const batchCode = generateReferenceCode('CONC');

      const [created] = await db
        .insert(adminReconciliations)
        .values({
          batchCode,
          providerId: prov.id,
          periodStart: parsed.data.periodStart,
          periodEnd: parsed.data.periodEnd,
          expectedVolumeCop: parsed.data.expectedVolumeCop,
          reportedVolumeCop: parsed.data.reportedVolumeCop,
          discrepancyCop,
          commissionCop,
          netSettlementCop,
          transactionCount: parsed.data.transactionCount,
          status,
          notes: parsed.data.notes,
          reviewedByUid: req.adminAuth!.uid,
        })
        .returning();

      await recordAdminAudit(req, {
        action: 'ADMIN_RECONCILIATION_CREATED',
        resourceType: 'reconciliation',
        resourceId: created.id,
        statusCode: 201,
        metadata: { batchCode, providerCode: prov.code, discrepancyCop, status },
      });

      res.status(201).json({ reconciliation: created });
    } catch (error) {
      sendSanitizedError(res, 'POST /reconciliations', error);
    }
  }
);

const patchReconSchema = z.object({
  status: z.enum(['PENDING', 'MATCHED', 'DISCREPANCY', 'SETTLED']),
  notes: z.string().trim().max(400).optional(),
});

adminRouter.patch(
  '/reconciliations/:id',
  requireAdminPermission('admin:reconciliations:write'),
  async (req: AdminRequest, res) => {
    const reconId = parsePositiveInt(req.params['id'] ?? '');
    if (!reconId) {
      res.status(400).json({ error: 'INVALID_ID', message: 'ID inválido.' });
      return;
    }

    const parsed = patchReconSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const [updated] = await db
        .update(adminReconciliations)
        .set({
          status: parsed.data.status,
          ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
          reviewedByUid: req.adminAuth!.uid,
          settledAt: parsed.data.status === 'SETTLED' ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(adminReconciliations.id, reconId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Conciliación no encontrada.' });
        return;
      }

      await recordAdminAudit(req, {
        action: 'ADMIN_RECONCILIATION_UPDATED',
        resourceType: 'reconciliation',
        resourceId: reconId,
        statusCode: 200,
        metadata: { batchCode: updated.batchCode, status: updated.status },
      });

      res.json({ reconciliation: updated });
    } catch (error) {
      sendSanitizedError(res, 'PATCH /reconciliations/:id', error);
    }
  }
);

// ============================================================================
// 8. PROVIDERS
// ============================================================================
adminRouter.get(
  '/providers',
  requireAdminPermission('admin:providers:read'),
  async (_req: AdminRequest, res) => {
    try {
      const rows = await db.select().from(adminProviders).orderBy(adminProviders.name);
      res.json({ providers: rows });
    } catch (error) {
      sendSanitizedError(res, 'GET /providers', error);
    }
  }
);

const createProviderSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9-]/g, '')),
  name: z.string().trim().min(3).max(120),
  category: z.enum(['TOLL_OPERATOR', 'TAG_SUPPLIER', 'PAYMENT_GATEWAY', 'PARTNER_MOBILITY']),
  nit: z.string().trim().max(30).optional().default(''),
  contactEmail: z.string().trim().email('Correo de contacto inválido.'),
  commissionRateBps: z.number().int().min(0).max(2500).default(250),
  settlementCycleDays: z.number().int().min(1).max(60).default(3),
  monthlyFixedCostCop: z.number().int().min(0).max(500000000).default(0),
});

adminRouter.post(
  '/providers',
  requireAdminPermission('admin:providers:write'),
  async (req: AdminRequest, res) => {
    const parsed = createProviderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const [created] = await db.insert(adminProviders).values(parsed.data).returning();
      await recordAdminAudit(req, {
        action: 'ADMIN_PROVIDER_CREATED',
        resourceType: 'provider',
        resourceId: created.id,
        statusCode: 201,
        metadata: { code: created.code, category: created.category },
      });
      res.status(201).json({ provider: created });
    } catch (error) {
      sendSanitizedError(res, 'POST /providers', error);
    }
  }
);

const patchProviderSchema = z.object({
  commissionRateBps: z.number().int().min(0).max(2500).optional(),
  settlementCycleDays: z.number().int().min(1).max(60).optional(),
  monthlyFixedCostCop: z.number().int().min(0).max(500000000).optional(),
  status: z.enum(['ACTIVE', 'PAUSED', 'ONBOARDING']).optional(),
});

adminRouter.patch(
  '/providers/:id',
  requireAdminPermission('admin:providers:write'),
  async (req: AdminRequest, res) => {
    const providerId = parsePositiveInt(req.params['id'] ?? '');
    if (!providerId) {
      res.status(400).json({ error: 'INVALID_ID', message: 'ID inválido.' });
      return;
    }

    const parsed = patchProviderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const [updated] = await db
        .update(adminProviders)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(adminProviders.id, providerId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Proveedor no encontrado.' });
        return;
      }

      await recordAdminAudit(req, {
        action: 'ADMIN_PROVIDER_UPDATED',
        resourceType: 'provider',
        resourceId: providerId,
        statusCode: 200,
        metadata: { code: updated.code, updatedFields: Object.keys(parsed.data) },
      });

      res.json({ provider: updated });
    } catch (error) {
      sendSanitizedError(res, 'PATCH /providers/:id', error);
    }
  }
);

// ============================================================================
// 9. SUPPORT TICKETS
// ============================================================================
adminRouter.get(
  '/support',
  requireAdminPermission('admin:support:read'),
  async (req: AdminRequest, res) => {
    try {
      const status = typeof req.query['status'] === 'string' ? req.query['status'].trim() : '';
      const rows =
        status && status !== 'ALL'
          ? await db
              .select()
              .from(supportTickets)
              .where(eq(supportTickets.status, status))
              .orderBy(desc(supportTickets.createdAt))
              .limit(100)
          : await db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)).limit(100);

      res.json({ tickets: rows });
    } catch (error) {
      sendSanitizedError(res, 'GET /support', error);
    }
  }
);

const createTicketSchema = z.object({
  userEmail: z.string().trim().email('Correo de usuario inválido.'),
  plate: z.string().trim().max(10).optional().default(''),
  category: z.enum([
    'TAG_ACTIVATION',
    'DISPUTED_TOLL',
    'RECHARGE_ISSUE',
    'ACCOUNT_ACCESS',
    'PARTNER_BENEFIT',
    'OTHER',
  ]),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  subject: z.string().trim().min(4).max(140),
  description: z.string().trim().min(6).max(1000),
});

adminRouter.post(
  '/support',
  requireAdminPermission('admin:support:write'),
  async (req: AdminRequest, res) => {
    const parsed = createTicketSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const ticketCode = generateReferenceCode('SUP');
      const [created] = await db
        .insert(supportTickets)
        .values({
          ...parsed.data,
          plate: parsed.data.plate.toUpperCase(),
          ticketCode,
          assignedToEmail: req.adminAuth!.email,
        })
        .returning();

      await recordAdminAudit(req, {
        action: 'ADMIN_SUPPORT_TICKET_CREATED',
        resourceType: 'support_ticket',
        resourceId: created.id,
        statusCode: 201,
        metadata: { ticketCode, category: created.category, priority: created.priority },
      });

      res.status(201).json({ ticket: created });
    } catch (error) {
      sendSanitizedError(res, 'POST /support', error);
    }
  }
);

const patchTicketSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  assignedToEmail: z.string().trim().max(120).optional(),
  resolutionNotes: z.string().trim().max(1000).optional(),
});

adminRouter.patch(
  '/support/:id',
  requireAdminPermission('admin:support:write'),
  async (req: AdminRequest, res) => {
    const ticketId = parsePositiveInt(req.params['id'] ?? '');
    if (!ticketId) {
      res.status(400).json({ error: 'INVALID_ID', message: 'ID inválido.' });
      return;
    }

    const parsed = patchTicketSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendValidationError(res, parsed);
      return;
    }

    try {
      const [updated] = await db
        .update(supportTickets)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(supportTickets.id, ticketId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Solicitud no encontrada.' });
        return;
      }

      await recordAdminAudit(req, {
        action: 'ADMIN_SUPPORT_TICKET_UPDATED',
        resourceType: 'support_ticket',
        resourceId: ticketId,
        statusCode: 200,
        metadata: { ticketCode: updated.ticketCode, status: updated.status },
      });

      res.json({ ticket: updated });
    } catch (error) {
      sendSanitizedError(res, 'PATCH /support/:id', error);
    }
  }
);

// ============================================================================
// 10. AUDIT LOGS
// ============================================================================
adminRouter.get(
  '/audit-logs',
  requireAdminPermission('admin:audit:read'),
  async (req: AdminRequest, res) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
      const rows = await db
        .select()
        .from(auditLogs)
        .where(
          q
            ? or(
                ilike(auditLogs.action, `%${q}%`),
                ilike(auditLogs.actorLabel, `%${q}%`),
                ilike(auditLogs.resourceType, `%${q}%`)
              )
            : undefined
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(100);

      res.json({ auditLogs: rows, count: rows.length });
    } catch (error) {
      sendSanitizedError(res, 'GET /audit-logs', error);
    }
  }
);
