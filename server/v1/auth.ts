import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../../src/db/index.ts';
import { apiKeys, auditLogs, users } from '../../src/db/schema.ts';
import { adminAuth } from '../../src/lib/firebase-admin.ts';
import { hashApiKey, isTroPassJwtFormat, verifyTroPassJwt } from './crypto.ts';
import { INITIAL_ADMIN_EMAIL, resolveScopesForRole, type V1Scope } from './permissions.ts';

export type V1AuthType = 'FIREBASE_ID_TOKEN' | 'TROPASS_JWT' | 'API_KEY';

export interface V1AuthContext {
  authType: V1AuthType;
  userId: number;
  uid: string;
  email: string;
  role: string;
  scopes: string[];
  actorLabel: string;
  apiKeyId?: number;
  partnerSlug?: string | null;
}

export interface V1Request extends Request {
  v1Auth?: V1AuthContext;
}

async function upsertUserFromFirebase(
  uid: string,
  email: string,
  fullName: string,
  emailVerified: boolean
) {
  const isBootstrapAdmin =
    emailVerified && email.toLowerCase() === INITIAL_ADMIN_EMAIL.toLowerCase();

  try {
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing.length > 0) {
      const row = existing[0];
      const nextRole = isBootstrapAdmin && row.role !== 'admin' ? 'admin' : row.role;
      if (row.email !== email || row.role !== nextRole || (!row.fullName && fullName)) {
        const updated = await db
          .update(users)
          .set({
            email,
            role: nextRole,
            fullName: row.fullName || fullName,
            updatedAt: new Date(),
          })
          .where(eq(users.id, row.id))
          .returning();
        return updated[0];
      }
      return row;
    }

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email,
        fullName,
        role: isBootstrapAdmin ? 'admin' : 'user',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          updatedAt: new Date(),
        },
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Error al sincronizar el usuario autenticado.', { cause: error });
  }
}

export async function authenticateV1(
  req: V1Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const rawApiKey =
    (typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : '') || '';
  const authHeader = req.headers.authorization || '';

  // 1. Enterprise / Partner API Key authentication (X-API-Key)
  if (rawApiKey) {
    try {
      const keyHash = hashApiKey(rawApiKey);
      const rows = await db
        .select({
          key: apiKeys,
          owner: users,
        })
        .from(apiKeys)
        .innerJoin(users, eq(apiKeys.ownerUserId, users.id))
        .where(eq(apiKeys.keyHash, keyHash))
        .limit(1);

      if (rows.length === 0) {
        res.status(401).json({
          error: 'UNAUTHORIZED',
          message: 'Clave API inválida o no registrada.',
        });
        return;
      }

      const { key, owner } = rows[0];
      if (key.status !== 'ACTIVE') {
        res.status(401).json({
          error: 'API_KEY_REVOKED',
          message: 'La clave API fue revocada.',
        });
        return;
      }
      if (key.expiresAt && key.expiresAt.getTime() < Date.now()) {
        res.status(401).json({
          error: 'API_KEY_EXPIRED',
          message: 'La clave API ha expirado.',
        });
        return;
      }

      // Fire-and-forget last_used_at update
      void db
        .update(apiKeys)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiKeys.id, key.id))
        .catch(() => {});

      req.v1Auth = {
        authType: 'API_KEY',
        userId: owner.id,
        uid: owner.uid,
        email: owner.email,
        role: owner.role,
        scopes: Array.isArray(key.scopes) ? key.scopes : [],
        actorLabel: `${key.name} (${key.keyPrefix}…)`,
        apiKeyId: key.id,
        partnerSlug: key.partnerSlug,
      };
      next();
      return;
    } catch (error) {
      console.error('API key authentication failed:', error);
      res.status(500).json({
        error: 'AUTH_STORAGE_ERROR',
        message: 'No se pudo validar la clave API en este momento.',
      });
      return;
    }
  }

  // 2. Bearer token authentication (TroPass JWT or Firebase ID Token)
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Se requiere encabezado Authorization: Bearer <token> o X-API-Key.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Token de autenticación vacío.',
    });
    return;
  }

  // 2a. TroPass Signed JWT (HS256)
  if (isTroPassJwtFormat(token)) {
    const claims = verifyTroPassJwt(token);
    if (!claims) {
      res.status(401).json({
        error: 'INVALID_JWT',
        message: 'El token JWT de TroPass es inválido o expiró.',
      });
      return;
    }
    try {
      const userRows = await db.select().from(users).where(eq(users.uid, claims.uid)).limit(1);
      if (userRows.length === 0) {
        res.status(401).json({
          error: 'USER_NOT_FOUND',
          message: 'Usuario asociado al token JWT no encontrado.',
        });
        return;
      }
      const userRow = userRows[0];
      req.v1Auth = {
        authType: 'TROPASS_JWT',
        userId: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        role: userRow.role,
        scopes: Array.isArray(claims.scopes) ? claims.scopes : resolveScopesForRole(userRow.role),
        actorLabel: `${userRow.email} [JWT]`,
      };
      next();
      return;
    } catch (error) {
      console.error('JWT user lookup failed:', error);
      res.status(500).json({
        error: 'INTERNAL_ERROR',
        message: 'Error al validar la sesión JWT.',
      });
      return;
    }
  }

  // 2b. Firebase ID Token verified cryptographically via firebase-admin
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? '';
    const fullName = typeof decoded.name === 'string' ? decoded.name : '';
    const userRow = await upsertUserFromFirebase(
      decoded.uid,
      email,
      fullName,
      Boolean(decoded.email_verified)
    );

    req.v1Auth = {
      authType: 'FIREBASE_ID_TOKEN',
      userId: userRow.id,
      uid: userRow.uid,
      email: userRow.email,
      role: userRow.role,
      scopes: resolveScopesForRole(userRow.role),
      actorLabel: userRow.email || userRow.uid,
    };
    next();
  } catch (error) {
    console.error('Firebase ID token verification failed:', error);
    res.status(401).json({
      error: 'INVALID_TOKEN',
      message: 'Token de autenticación inválido o expirado.',
    });
  }
}

export function requireScope(...requiredScopes: V1Scope[]) {
  return (req: V1Request, res: Response, next: NextFunction): void => {
    const auth = req.v1Auth;
    if (!auth) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Sesión requerida.' });
      return;
    }

    const granted = new Set(auth.scopes);
    const missing = requiredScopes.filter((scope) => !granted.has(scope));
    if (missing.length > 0) {
      void recordAuditLog(req, {
        action: 'ACCESS_DENIED_SCOPE',
        resourceType: 'authorization',
        resourceId: req.path,
        statusCode: 403,
        metadata: { missingScopes: missing },
      });
      res.status(403).json({
        error: 'INSUFFICIENT_SCOPE',
        message: 'Permisos insuficientes para ejecutar esta operación.',
        requiredScopes: missing,
      });
      return;
    }
    next();
  };
}

export async function recordAuditLog(
  req: V1Request,
  entry: {
    action: string;
    resourceType: string;
    resourceId?: string | number;
    statusCode: number;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    const auth = req.v1Auth;
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
        : req.ip) || '';

    await db.insert(auditLogs).values({
      actorUserId: auth?.userId ?? null,
      actorUid: auth?.uid ?? 'anonymous',
      actorType: auth?.authType ?? 'FIREBASE_ID_TOKEN',
      actorLabel: auth?.actorLabel ?? 'anonymous',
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
    console.error('Failed to persist audit log:', error);
  }
}
