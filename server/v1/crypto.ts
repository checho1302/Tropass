import crypto from 'node:crypto';
import net from 'node:net';

// Process-scoped fallback secret generated via CSPRNG if env var is not configured.
// Never uses a hardcoded string literal.
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32);

function getJwtSecretBuffer(): Buffer {
  const configured = process.env['TROPASS_JWT_SECRET'];
  if (configured && configured.trim().length >= 32) {
    return crypto.createHash('sha256').update(configured.trim()).digest();
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

function getWebhookEncryptionKey(): Buffer {
  const configured =
    process.env['TROPASS_WEBHOOK_KMS_KEY'] || process.env['TROPASS_JWT_SECRET'];
  if (configured && configured.trim().length >= 16) {
    return crypto.createHash('sha256').update(`wh-kms:${configured.trim()}`).digest();
  }
  return crypto.createHash('sha256').update(EPHEMERAL_FALLBACK_SECRET).digest();
}

export interface TroPassJwtPayload {
  iss: 'tropass-api-v1';
  sub: string; // Firebase UID
  uid: string;
  userId: number;
  email: string;
  role: string;
  scopes: string[];
  iat: number;
  exp: number;
  jti: string;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signTroPassJwt(
  claims: Omit<TroPassJwtPayload, 'iss' | 'iat' | 'exp' | 'jti'>,
  ttlSeconds = 3600
): { token: string; expiresAt: string; payload: TroPassJwtPayload } {
  const now = Math.floor(Date.now() / 1000);
  const clampedTtl = Math.max(300, Math.min(ttlSeconds, 86400));
  const payload: TroPassJwtPayload = {
    iss: 'tropass-api-v1',
    ...claims,
    iat: now,
    exp: now + clampedTtl,
    jti: `tpj_${crypto.randomBytes(12).toString('hex')}`,
  };

  const headerEncoded = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadEncoded = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${headerEncoded}.${payloadEncoded}`;

  const signature = crypto
    .createHmac('sha256', getJwtSecretBuffer())
    .update(signingInput)
    .digest('base64url');

  return {
    token: `${signingInput}.${signature}`,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    payload,
  };
}

export function verifyTroPassJwt(token: string): TroPassJwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    if (!headerB64 || !payloadB64 || !sigB64) return null;

    const header = JSON.parse(base64UrlDecode(headerB64)) as { alg?: string; typ?: string };
    if (header.alg !== 'HS256') return null;

    const expectedSig = crypto
      .createHmac('sha256', getJwtSecretBuffer())
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    const actualSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== actualSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

    const payload = JSON.parse(base64UrlDecode(payloadB64)) as Partial<TroPassJwtPayload>;
    if (payload.iss !== 'tropass-api-v1') return null;
    if (!payload.sub || !payload.uid || typeof payload.userId !== 'number') return null;

    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= now) return null;
    if (typeof payload.iat !== 'number' || payload.iat > now + 60) return null;

    return payload as TroPassJwtPayload;
  } catch {
    return null;
  }
}

export function isTroPassJwtFormat(token: string): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(base64UrlDecode(parts[1])) as { iss?: string };
    return payload.iss === 'tropass-api-v1';
  } catch {
    return false;
  }
}

export function generateEnterpriseApiKey(partnerSlug?: string | null): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const prefixTag = partnerSlug === 'no-me-lavo' ? 'tp_nml_' : 'tp_ent_';
  const randomSecret = crypto.randomBytes(24).toString('base64url');
  const rawKey = `${prefixTag}${randomSecret}`;
  const keyPrefix = rawKey.slice(0, 14);
  const keyHash = hashApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function generateWebhookSecret(): {
  rawSecret: string;
  hint: string;
  hash: string;
  encrypted: string;
} {
  const rawSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
  const hint = `whsec_...${rawSecret.slice(-6)}`;
  const hash = crypto.createHash('sha256').update(rawSecret).digest('hex');
  const encrypted = encryptWebhookSecret(rawSecret);
  return { rawSecret, hint, hash, encrypted };
}

export function encryptWebhookSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getWebhookEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${authTag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptWebhookSecret(ciphertext: string): string | null {
  try {
    const [ivHex, tagHex, dataHex] = ciphertext.split('.');
    if (!ivHex || !tagHex || !dataHex) return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getWebhookEncryptionKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function signWebhookPayload(secret: string, bodyString: string, timestampSec?: number): string {
  const ts = timestampSec ?? Math.floor(Date.now() / 1000);
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${bodyString}`)
    .digest('hex');
  return `t=${ts},v1=${digest}`;
}

export function verifyWebhookSignature(
  secret: string,
  bodyString: string,
  signatureHeader: string,
  maxSkewSeconds = 300
): boolean {
  try {
    const parts = Object.fromEntries(
      signatureHeader.split(',').map((item) => {
        const idx = item.indexOf('=');
        return idx > 0 ? [item.slice(0, idx).trim(), item.slice(idx + 1).trim()] : ['', ''];
      })
    );
    const ts = Number(parts['t']);
    const providedHex = parts['v1'];
    if (!Number.isFinite(ts) || !providedHex) return false;
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - ts) > maxSkewSeconds) return false;

    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${bodyString}`)
      .digest();
    const provided = Buffer.from(providedHex, 'hex');
    if (expected.length !== provided.length) return false;
    return crypto.timingSafeEqual(expected, provided);
  } catch {
    return false;
  }
}

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    return (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:169.254.') ||
      normalized.startsWith('::ffff:192.168.')
    );
  }
  return false;
}

export function validateWebhookTargetUrl(rawUrl: string): { ok: true; url: string } | { ok: false; reason: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { ok: false, reason: 'El webhook debe usar protocolo HTTPS obligatorio.' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, reason: 'La URL del webhook no puede contener credenciales embebidas.' };
    }
    if (parsed.port && parsed.port !== '443') {
      return { ok: false, reason: 'Solo se permite el puerto HTTPS estándar (443).' };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.localhost') ||
      hostname === 'metadata.google.internal' ||
      hostname === 'metadata'
    ) {
      return { ok: false, reason: 'No se permiten destinos locales o internos (protección SSRF).' };
    }
    if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
      return { ok: false, reason: 'No se permiten direcciones IP privadas o reservadas.' };
    }
    if (!hostname.includes('.')) {
      return { ok: false, reason: 'El destino debe ser un dominio público válido.' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, reason: 'URL de webhook inválida.' };
  }
}

export function generateCredentialCode(): string {
  const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
  const partB = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `TP-CO-${partA}-${partB}`;
}

export function generateReferenceCode(prefix: string): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${stamp}-${suffix}`;
}
