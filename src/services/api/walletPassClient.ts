import { auth } from '../../lib/firebase';

export interface WalletPassIntermediaryState {
  intermediaryConfirmed: boolean;
  tollPaymentEnabled: boolean;
  label: string;
  honestyNotice: string;
}

export interface WalletPassesSyncResponse {
  syncedAt: string;
  backendBalanceCop: number | null;
  autoPayEnabled: boolean;
  integrations: {
    appleWallet: {
      officialSpec: string;
      signingConfigured: boolean;
      passTypeIdentifier: string;
    };
    googleWallet: {
      officialSpec: string;
      signingConfigured: boolean;
    };
  };
  backendCredentials: {
    plate: string;
    credentialCode: string;
    status: string;
    tagProviderStatus: string;
    tagReference: string | null;
    intermediaryConfirmed: boolean;
    tollPaymentEnabled: boolean;
    label: string;
    honestyNotice: string;
  }[];
}

export interface AppleWalletPassResponse {
  provider: 'APPLE_WALLET';
  signingConfigured: boolean;
  mode: string;
  serialNumber: string;
  intermediary: WalletPassIntermediaryState;
  passJson: Record<string, unknown>;
  setupRequirements: string | null;
}

export interface GoogleWalletPassResponse {
  provider: 'GOOGLE_WALLET';
  signingConfigured: boolean;
  mode: string;
  objectId: string;
  saveUrl: string | null;
  intermediary: WalletPassIntermediaryState;
  genericObject: Record<string, unknown>;
  setupRequirements: string | null;
}

export interface WalletPassRequestPayload {
  plate: string;
  credentialCode: string;
  brand: string;
  model: string;
  category: string;
  walletBalanceCop: number;
  autoPayEnabled: boolean;
  tagProviderStatus: string;
  tagReference?: string | null;
  credentialStatus: string;
}

async function fetchWalletPassApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Inicia sesión para sincronizar tu credencial digital.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`/api/v1/wallet-passes${path}`, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string; error?: string };
  if (!res.ok) {
    throw new Error(data.message || data.error || `Error HTTP ${res.status}`);
  }
  return data;
}

export const walletPassClient = {
  getSyncStatus() {
    return fetchWalletPassApi<WalletPassesSyncResponse>('/status', { method: 'GET' });
  },
  prepareAppleWalletPass(payload: WalletPassRequestPayload) {
    return fetchWalletPassApi<AppleWalletPassResponse>('/apple', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  prepareGoogleWalletPass(payload: WalletPassRequestPayload) {
    return fetchWalletPassApi<GoogleWalletPassResponse>('/google', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
