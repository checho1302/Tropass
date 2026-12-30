import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../../src/db/index.ts';
import { auditLogs, users } from '../../src/db/schema.ts';
import { adminAuth } from '../../src/lib/firebase-admin.ts';
import { isTroPassJwtFormat, verifyTroPassJwt } from '../v1/crypto.ts';
import { INITIAL_ADMIN_EMAIL } from '../v1/permissions.ts';

export const ADMIN_ROLES = [
  'super_admin',
  'operations_admin',
  'finance_admin',
  'support_agent',
  'auditor',
] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ALL_USER_ROLES = ['user', 'fleet_manager', ...ADMIN_ROLES] as const;
export type PlatformUserRole = (typeof ALL_USER_ROLES)[number];

export const ADMIN_PERMISSIONS = [
  'admin:analytics:read',
  'admin:users:read',
  'admin:users:write',
  'admin:roles:manage',
  'admin:vehicles:read',
  'admin:vehicles:write',
  'admin:tags:manage',
  'admin:transactions:read',
  'admin:transactions:refund',
  'admin:finance:read',
  'admin:finance:write',
  'admin:reconciliations:read',
  'admin:reconciliations:write',
  'admin:providers:read',
  'admin:providers:write',
  'admin:support:read',
  'admin:support:write',
  'admin:audit:read',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export interface RoleDefinition {
  role: AdminRole;
  label: string;
  description: string;
  permissions: AdminPermission[];
}

export const ADMIN_ROLE_MATRIX: Record<AdminRole, RoleDefinition> = {
  super_admin: {
    role: 'super_admin',
    label: 'Super Administrador',
    description: 'Control total sobre plataforma, finanzas, operaciones, roles y auditoría.',
    permissions: [...ADMIN_PERMISSIONS],
  },
  operations_admin: {
    role: 'operations_admin',
    label: 'Administrador de Operaciones',
    description: 'Gestiona usuarios, vehículos, TAG físicos, proveedores y tickets de soporte.',
    permissions: [
      'admin:analytics:read',
      'admin:users:read',
      'admin:users:write',
      'admin:vehicles:read',
      'admin:vehicles:write',
      'admin:tags:manage',
      'admin:transactions:read',
      'admin:providers:read',
      'admin:providers:write',
      'admin:support:read',
      'admin:support:write',
      'admin:audit:read',
    ],
  },
  finance_admin: {
    role: 'finance_admin',
    label: 'Administrador Financiero',
    description: 'Gestiona ingresos, comisiones, costos, conciliaciones, reembolsos y proveedores.',
    permissions: [
      'admin:analytics:read',
      'admin:users:read',
      'admin:transactions:read',
      'admin:transactions:refund',
      'admin:finance:read',
      'admin:finance:write',
      'admin:reconciliations:read',
      'admin:reconciliations:write',
      'admin:providers:read',
      'admin:providers:write',
      'admin:audit:read',
    ],
  },
  support_agent: {
    role: 'support_agent',
    label: 'Agente de Soporte',
    description: 'Atiende solicitudes de soporte y consulta cuentas, vehículos, TAG y transacciones.',
    permissions: [
      'admin:analytics:read',
      'admin:users:read',
      'admin:vehicles:read',
      'admin:transactions:read',
      'admin:support:read',
      'admin:support:write',
    ],
  },
  auditor: {
    role: 'auditor',
    label: 'Auditor (Solo Lectura)',
    description: 'Acceso de solo lectura a métricas, transacciones, conciliaciones y trazabilidad.',
    permissions: [
      'admin:analytics:read',
      'admin:users:read',
      'admin:vehicles:read',
      'admin:transactions:read',
      'admin:finance:read',
      'admin:reconciliations:read',
      'admin:providers:read',
      'admin:support:read',
      'admin:audit:read',
    ],
  },
};

export function normalizeAdminRole(role: string): AdminRole | null {
  if (role === 'admin' || role === 'super_admin') return 'super_admin';
  if ((ADMIN_ROLES as readonly string[]).includes(role)) {
    return role as AdminRole;
  }
  return null;
}

export interface AdminAuthContext {
  userId: number;
  uid: string;
  email: string;
  fullName: string;
  role: AdminRole;
  permissions: AdminPermission[];
  authType: 'FIREBASE_ID_TOKEN' | 'TROPASS_JWT';
}

export interface AdminRequest extends Request {
  adminAuth?: AdminAuthContext;
}

async function resolveAdminUser(
  uid: string,
  email: string,
  fullName: string,
  emailVerified: boolean
) {
  const isBootstrapSuperAdmin =
    emailVerified && email.toLowerCase() === INITIAL_ADMIN_EMAIL.toLowerCase();

  const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  if (existing.length > 0) {
    const row = existing[0];
    if (isBootstrapSuperAdmin && row.role !== 'super_admin') {
      const [updated] = await db
        .update(users)
        .set({ role: 'super_admin', email, updatedAt: new Date() })
        .where(eq(users.id, row.id))
        .returning();
      return updated;
    }
    return row;
  }

  const [created] = await db
    .insert(users)
    .values({
      uid,
      email,
      fullName,
      role: isBootstrapSuperAdmin ? 'super_admin' : 'user',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email, updatedAt: new Date() },
    })
    .returning();
  return created;
}

export async function authenticateAdmin(
  req: AdminRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Inicia sesión con una cuenta administrativa autorizada.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Token de sesión vacío.' });
    return;
  }

  try {
    let userRow: typeof users.$inferSelect | null = null;
    let authType: 'FIREBASE_ID_TOKEN' | 'TROPASS_JWT' = 'FIREBASE_ID_TOKEN';

    if (isTroPassJwtFormat(token)) {
      const claims = verifyTroPassJwt(token);
      if (!claims) {
        res.status(401).json({ error: 'INVALID_JWT', message: 'Token JWT inválido o expirado.' });
        return;
      }
      const rows = await db.select().from(users).where(eq(users.uid, claims.uid)).limit(1);
      userRow = rows[0] ?? null;
      authType = 'TROPASS_JWT';
    } else {
      const decoded = await adminAuth.verifyIdToken(token);
      userRow = await resolveAdminUser(
        decoded.uid,
        decoded.email ?? '',
        typeof decoded.name === 'string' ? decoded.name : '',
        Boolean(decoded.email_verified)
      );
      authType = 'FIREBASE_ID_TOKEN';
    }

    if (!userRow) {
      res.status(401).json({ error: 'USER_NOT_FOUND', message: 'Cuenta no encontrada.' });
      return;
    }

    const adminRole = normalizeAdminRole(userRow.role);
    if (!adminRole) {
      res.status(403).json({
        error: 'ADMIN_ACCESS_REQUIRED',
        message: 'Esta cuenta no tiene un rol administrativo asignado.',
      });
      return;
    }

    req.adminAuth = {
      userId: userRow.id,
      uid: userRow.uid,
      email: userRow.email,
      fullName: userRow.fullName || userRow.email,
      role: adminRole,
      permissions: ADMIN_ROLE_MATRIX[adminRole].permissions,
      authType,
    };
    next();
  } catch (error) {
    console.error('[Admin Auth] verification failed:', error);
    res.status(401).json({
      error: 'INVALID_TOKEN',
      message: 'No se pudo validar tu sesión administrativa.',
    });
  }
}

export function requireAdminPermission(...required: AdminPermission[]) {
  return (req: AdminRequest, res: Response, next: NextFunction): void => {
    const auth = req.adminAuth;
    if (!auth) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sesión administrativa requerida.' });
      return;
    }
    const granted = new Set(auth.permissions);
    const missing = required.filter((perm) => !granted.has(perm));
    if (missing.length > 0) {
      void recordAdminAudit(req, {
        action: 'ADMIN_PERMISSION_DENIED',
        resourceType: 'admin_rbac',
        resourceId: req.path,
        statusCode: 403,
        metadata: { role: auth.role, missingPermissions: missing },
      });
      res.status(403).json({
        error: 'FORBIDDEN_ADMIN_PERMISSION',
        message: 'Tu rol administrativo no tiene permiso para realizar esta acción.',
        requiredPermissions: missing,
      });
      return;
    }
    next();
  };
}

export async function recordAdminAudit(
  req: AdminRequest,
  entry: {
    action: string;
    resourceType: string;
    resourceId?: string | number;
    statusCode: number;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    const auth = req.adminAuth;
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
        : req.ip) || '';

    await db.insert(auditLogs).values({
      actorUserId: auth?.userId ?? null,
      actorUid: auth?.uid ?? 'unknown',
      actorType: auth?.authType ?? 'FIREBASE_ID_TOKEN',
      actorLabel: auth ? `${auth.email} [${auth.role}]` : 'unknown',
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId !== undefined ? String(entry.resourceId) : '',
      httpMethod: req.method,
      path: req.originalUrl.split('?')[0],
      statusCode: entry.statusCode,
      ipAddress: ip.slice(0, 64),
      metadata: entry.metadata ?? {},
    });
  } catch (error) {
    console.error('[Admin Audit] write failed:', error);
  }
}
