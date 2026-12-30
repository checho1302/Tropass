import crypto from 'node:crypto';
import type { IpRevEnvironmentMode } from '../../shared/iprevTypes';
import { validateAuthorizedGatewayUrl } from './validators';

export interface IpRevGatewayStatus {
  mode: IpRevEnvironmentMode;
  externalGatewayConfigured: boolean;
  intermediaryCodeConfigured: boolean;
  note: string;
}

export interface SignedOutboundEnvelope<T> {
  timestampIso: string;
  intermediaryCode: string;
  hmacSha256: string;
  payload: T;
}

/**
 * Interfaz desacoplada para futura conexión con operadores reales habilitados en el sistema IP/REV
 * (Ministerio de Transporte / Acuerdos OBIP). No contiene URLs gubernamentales inventadas ni credenciales.
 */
export interface IIpRevExternalGateway {
  getStatus(): IpRevGatewayStatus;
  dispatchSignedEvent?<T>(relativePath: string, payload: T): Promise<{ accepted: boolean; reference: string }>;
}

/**
 * Adaptador por defecto: entorno de pruebas independiente (Sandbox) que opera de forma autónoma
 * sin inventar APIs oficiales ni simular acreditación gubernamental.
 */
export class IndependentSandboxGateway implements IIpRevExternalGateway {
  getStatus(): IpRevGatewayStatus {
    return {
      mode: 'INDEPENDENT_SANDBOX',
      externalGatewayConfigured: false,
      intermediaryCodeConfigured: Boolean(process.env.IPREV_INTERMEDIARY_CODE?.trim()),
      note:
        'Entorno de pruebas independiente activo. Las integraciones externas IP/REV solo se habilitan al configurar credenciales autorizadas en variables de entorno del servidor.',
    };
  }
}

/**
 * Adaptador HTTP firmado (HMAC-SHA256) preparado para recibir credenciales reales tras habilitación
 * oficial y firma de acuerdos OBIP (Anexo 4 — Resolución 20213040035125).
 */
export class AuthorizedHttpIpRevGateway implements IIpRevExternalGateway {
  private readonly baseUrl: URL;
  private readonly intermediaryCode: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly hmacSecret: string;

  constructor(config: {
    baseUrl: string;
    intermediaryCode: string;
    clientId: string;
    clientSecret: string;
    hmacSecret: string;
  }) {
    this.baseUrl = validateAuthorizedGatewayUrl(config.baseUrl);
    this.intermediaryCode = config.intermediaryCode;
    this.clientId = config.clientId;
    this.clientSecret = config.clientSecret;
    this.hmacSecret = config.hmacSecret;
  }

  getStatus(): IpRevGatewayStatus {
    return {
      mode: 'AUTHORIZED_EXTERNAL_GATEWAY',
      externalGatewayConfigured: true,
      intermediaryCodeConfigured: Boolean(this.intermediaryCode),
      note: 'Pasarela externa IP/REV configurada desde secretos del servidor.',
    };
  }

  signPayload<T>(payload: T): SignedOutboundEnvelope<T> {
    const timestampIso = new Date().toISOString();
    const bodyText = JSON.stringify(payload);
    const hmacSha256 = crypto
      .createHmac('sha256', this.hmacSecret)
      .update(`${timestampIso}.${this.intermediaryCode}.${bodyText}`)
      .digest('hex');

    return {
      timestampIso,
      intermediaryCode: this.intermediaryCode,
      hmacSha256,
      payload,
    };
  }

  async dispatchSignedEvent<T>(
    relativePath: string,
    payload: T
  ): Promise<{ accepted: boolean; reference: string }> {
    const safeRelative = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
    const targetUrl = new URL(safeRelative, this.baseUrl);
    if (targetUrl.origin !== this.baseUrl.origin) {
      throw new Error('Ruta de destino fuera del dominio autorizado IP/REV.');
    }

    const envelope = this.signPayload(payload);
    const response = await fetch(targetUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-IPREV-Intermediary': this.intermediaryCode,
        'X-IPREV-Client-Id': this.clientId,
        'X-IPREV-Timestamp': envelope.timestampIso,
        'X-IPREV-Signature': envelope.hmacSha256,
        Authorization: `Bearer ${this.clientSecret}`,
      },
      body: JSON.stringify(envelope.payload),
    });

    if (!response.ok) {
      throw new Error(`El proveedor IP/REV respondió con estado HTTP ${response.status}.`);
    }

    const data = (await response.json().catch(() => ({}))) as { reference?: string };
    return {
      accepted: true,
      reference: data.reference || `EXT-${Date.now().toString(36).toUpperCase()}`,
    };
  }
}

export function createIpRevGatewayFromEnv(): IIpRevExternalGateway {
  const envMode = (process.env.IPREV_ENV || 'sandbox').trim().toLowerCase();
  const baseUrl = (process.env.IPREV_GATEWAY_BASE_URL || '').trim();
  const intermediaryCode = (process.env.IPREV_INTERMEDIARY_CODE || '').trim();
  const clientId = (process.env.IPREV_CLIENT_ID || '').trim();
  const clientSecret = (process.env.IPREV_CLIENT_SECRET || '').trim();
  const hmacSecret = (process.env.IPREV_HMAC_SIGNING_SECRET || '').trim();

  if (
    envMode === 'production' &&
    baseUrl &&
    intermediaryCode &&
    clientId &&
    clientSecret &&
    hmacSecret
  ) {
    return new AuthorizedHttpIpRevGateway({
      baseUrl,
      intermediaryCode,
      clientId,
      clientSecret,
      hmacSecret,
    });
  }

  return new IndependentSandboxGateway();
}
