import { auth } from '../../lib/firebase';

export interface V1AuthMeResponse {
  authenticated: boolean;
  authType: 'FIREBASE_ID_TOKEN' | 'TROPASS_JWT' | 'API_KEY';
  uid: string;
  email: string;
  role: string;
  partnerSlug: string | null;
  scopes: string[];
  availableScopes: string[];
}

export interface V1JwtTokenResponse {
  accessToken: string;
  tokenType: 'Bearer';
  algorithm: string;
  issuer: string;
  jti: string;
  expiresAt: string;
  role: string;
  scopes: string[];
}

export interface V1BalanceResponse {
  currency: string;
  walletBalanceCop: number;
  lowBalanceAlert: boolean;
  autoPayEnabled: boolean;
  autoRechargeEnabled: boolean;
  autoRechargeThresholdCop: number;
  autoRechargeAmountCop: number;
  summary30d: {
    creditsCop: number;
    debitsCop: number;
    transactionCount: number;
  };
}

export interface V1ApiKeyRecord {
  id: number;
  name: string;
  keyPrefix: string;
  partnerSlug: string | null;
  scopes: string[];
  status: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface V1WebhookSubscription {
  id: number;
  name: string;
  partnerSlug: string | null;
  targetUrl: string;
  events: string[];
  signingSecretHint: string;
  active: boolean;
  createdAt: string;
}

export interface V1WebhookDelivery {
  id: number;
  subscriptionId: number;
  eventId: string;
  eventType: string;
  signatureHeader: string;
  httpStatus: number | null;
  delivered: boolean;
  responseExcerpt: string;
  createdAt: string;
}

export interface V1AuditLogRecord {
  id: number;
  actorUid: string;
  actorType: string;
  actorLabel: string;
  action: string;
  resourceType: string;
  resourceId: string;
  httpMethod: string;
  path: string;
  statusCode: number;
  ipAddress: string;
  createdAt: string;
}

export interface V1PartnerLinkRecord {
  id: number;
  partnerSlug: string;
  externalCustomerRef: string;
  externalVehicleRef: string | null;
  plate: string;
  consentScopes: string[];
  status: string;
  lastSyncedAt: string | null;
  createdAt: string;
}

export interface V1NoMeLavoMobilitySummary {
  partner: string;
  dataSharingBoundary: string;
  hasSufficientTollBalance: boolean;
  linkedVehicles: {
    linkId: number;
    externalCustomerRef: string;
    externalVehicleRef: string | null;
    plate: string;
    consentScopes: string[];
    vehicleCategory: string | null;
    credentialCode: string | null;
    credentialStatus: string;
    electronicTollReady: boolean;
  }[];
}

export interface V1OpenApiDoc {
  openapi: string;
  info: { title: string; version: string; description: string };
  servers?: { url: string; description?: string }[];
  paths: Record<string, Record<string, { summary?: string; tags?: string[] }>>;
}

async function v1Fetch<T>(
  path: string,
  init: RequestInit = {},
  overrideAuth?: { jwt?: string; apiKey?: string }
): Promise<T> {
  const headers = new Headers(init.headers);

  if (overrideAuth?.apiKey) {
    headers.set('X-API-Key', overrideAuth.apiKey);
  } else if (overrideAuth?.jwt) {
    headers.set('Authorization', `Bearer ${overrideAuth.jwt}`);
  } else {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Debes iniciar sesión para acceder a la API TroPass v1.');
    }
    const idToken = await user.getIdToken();
    headers.set('Authorization', `Bearer ${idToken}`);
  }

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`/api/v1${path}`, { ...init, headers });
  const data = (await response.json().catch(() => ({}))) as T & {
    message?: string;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(data.message || data.error || `Error HTTP ${response.status}`);
  }
  return data;
}

export const v1ApiClient = {
  async getOpenApiSpec(): Promise<V1OpenApiDoc> {
    const response = await fetch('/api/v1/openapi.json');
    if (!response.ok) {
      throw new Error('No se pudo cargar la especificación OpenAPI.');
    }
    return (await response.json()) as V1OpenApiDoc;
  },

  getAuthMe(overrideAuth?: { jwt?: string; apiKey?: string }) {
    return v1Fetch<V1AuthMeResponse>('/auth/me', { method: 'GET' }, overrideAuth);
  },

  issueJwtToken(ttlSeconds = 3600) {
    return v1Fetch<V1JwtTokenResponse>('/auth/token', {
      method: 'POST',
      body: JSON.stringify({ ttlSeconds }),
    });
  },

  getBalance(overrideAuth?: { jwt?: string; apiKey?: string }) {
    return v1Fetch<V1BalanceResponse>('/balances', { method: 'GET' }, overrideAuth);
  },

  getVehicles() {
    return v1Fetch<{
      vehicles: {
        id: number;
        plate: string;
        brand: string;
        model: string;
        category: string;
        status: string;
        credential: { credentialCode: string; status: string } | null;
      }[];
    }>('/vehicles');
  },

  registerVehicle(input: {
    plate: string;
    brand: string;
    model: string;
    category: 'I' | 'II' | 'III' | 'IV' | 'V';
  }) {
    return v1Fetch<{ vehicle: { id: number; plate: string }; credential: { credentialCode: string } }>(
      '/vehicles',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  },

  recharge(amountCop: number, method: 'PSE' | 'ONEPAY' | 'CARD' | 'NEQUI' = 'ONEPAY') {
    return v1Fetch<{ walletBalanceCop: number; recharge: { referenceCode: string } }>('/recharges', {
      method: 'POST',
      body: JSON.stringify({
        amountCop,
        method,
        idempotencyKey: `ui_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      }),
    });
  },

  getTolls() {
    return v1Fetch<{
      tolls: { id: number; stationCode: string; name: string; corridor: string; tariffsCop: Record<string, number> }[];
    }>('/tolls');
  },

  chargeToll(vehicleId: number, stationCode: string) {
    return v1Fetch<{ transaction: { referenceCode: string; amountCop: number }; walletBalanceCop: number }>(
      '/tolls/charge',
      {
        method: 'POST',
        body: JSON.stringify({
          vehicleId,
          stationCode,
          channel: 'API_V1',
          idempotencyKey: `toll_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        }),
      }
    );
  },

  listApiKeys() {
    return v1Fetch<{ apiKeys: V1ApiKeyRecord[] }>('/api-keys');
  },

  createApiKey(input: {
    name: string;
    partnerSlug?: 'no-me-lavo' | 'enterprise' | null;
    scopes?: string[];
    expiresInDays?: number;
  }) {
    return v1Fetch<{ apiKey: V1ApiKeyRecord; secretKeyOnce: string }>('/api-keys', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  revokeApiKey(id: number) {
    return v1Fetch<{ revoked: boolean }>(`/api-keys/${id}`, { method: 'DELETE' });
  },

  listWebhooks() {
    return v1Fetch<{
      subscriptions: V1WebhookSubscription[];
      deliveries: V1WebhookDelivery[];
      supportedEvents: string[];
    }>('/webhooks');
  },

  createWebhook(input: {
    name: string;
    partnerSlug?: 'no-me-lavo' | 'enterprise' | null;
    targetUrl: string;
    events: string[];
  }) {
    return v1Fetch<{ subscription: V1WebhookSubscription; signingSecretOnce: string }>('/webhooks', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  testWebhook(id: number) {
    return v1Fetch<{ delivery: V1WebhookDelivery }>(`/webhooks/${id}/test`, {
      method: 'POST',
    });
  },

  deleteWebhook(id: number) {
    return v1Fetch<{ deleted: boolean }>(`/webhooks/${id}`, { method: 'DELETE' });
  },

  listAuditLogs(limit = 30) {
    return v1Fetch<{ auditLogs: V1AuditLogRecord[]; count: number }>(`/audit-logs?limit=${limit}`);
  },

  listNoMeLavoLinks() {
    return v1Fetch<{ partner: string; isolationModel: string; links: V1PartnerLinkRecord[] }>(
      '/partners/no-me-lavo/links'
    );
  },

  upsertNoMeLavoLink(input: {
    externalCustomerRef: string;
    externalVehicleRef?: string;
    plate: string;
    consentScopes: ('mobility.status' | 'credential.eligibility' | 'wash.benefits')[];
  }) {
    return v1Fetch<{ link: V1PartnerLinkRecord }>('/partners/no-me-lavo/links', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  revokeNoMeLavoLink(id: number) {
    return v1Fetch<{ revoked: boolean }>(`/partners/no-me-lavo/links/${id}`, {
      method: 'DELETE',
    });
  },

  getNoMeLavoMobilitySummary(overrideAuth?: { jwt?: string; apiKey?: string }) {
    return v1Fetch<V1NoMeLavoMobilitySummary>(
      '/partners/no-me-lavo/mobility-summary',
      { method: 'GET' },
      overrideAuth
    );
  },

  sendNoMeLavoEvent(input: {
    eventId: string;
    eventType: 'wash.completed' | 'membership.synced' | 'loyalty.credit_awarded';
    externalCustomerRef: string;
    plate?: string;
    benefitCreditCop?: number;
    note?: string;
  }) {
    return v1Fetch<{ accepted: boolean; referenceCode: string; walletBalanceCop: number | null }>(
      '/partners/no-me-lavo/events',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  },
};
