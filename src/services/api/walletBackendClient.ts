import { auth } from '../../lib/firebase';
import type {
  LedgerJournalEntry,
  OnePayChannel,
  OnePayPaymentIntent,
  OnePaySettlementRow,
  WalletBackendSnapshot,
  WalletDigitalReceipt,
  WalletReconciliationReport,
} from '../../../shared/walletTypes';

export class WalletApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = 'WALLET_ERROR') {
    super(message);
    this.name = 'WalletApiError';
    this.status = status;
    this.code = code;
  }
}

async function callWalletApi<T>(
  path: string,
  init?: RequestInit & { idempotencyKey?: string }
): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new WalletApiError('Inicia sesión para operar la billetera TroPass.', 401, 'AUTH_REQUIRED');
  }

  const token = await user.getIdToken();
  const extraHeaders: Record<string, string> = {};
  if (init?.idempotencyKey) {
    extraHeaders['x-idempotency'] = init.idempotencyKey;
  }

  const response = await fetch(`/api/wallet${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...extraHeaders,
      ...(init?.headers ?? {}),
    },
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const msg =
      (payload && typeof payload.message === 'string' && payload.message) ||
      `Error ${response.status} en la billetera TroPass.`;
    const code = (payload && typeof payload.error === 'string' && payload.error) || 'WALLET_HTTP_ERROR';
    throw new WalletApiError(msg, response.status, code);
  }

  return payload as T;
}

export const walletBackendClient = {
  getState(): Promise<WalletBackendSnapshot> {
    return callWalletApi<WalletBackendSnapshot>('/state', { method: 'GET' });
  },

  syncHistory(
    transactions: Array<{
      referenceCode: string;
      type: string;
      direction: string;
      amount: number;
      balanceAfter: number;
      title: string;
      paymentMethod: string;
      vehiclePlate: string;
      createdAtIso?: string;
    }>
  ): Promise<{ syncedCount: number }> {
    return callWalletApi<{ syncedCount: number }>('/sync-history', {
      method: 'POST',
      body: JSON.stringify({ transactions }),
    });
  },

  createOnePayPayment(payload: {
    amountCop: number;
    method: OnePayChannel;
    title?: string;
    idempotencyKey: string;
    maskedInstrument?: string;
    phone?: string;
    isAutoRecharge?: boolean;
    autoConfirmInSandbox?: boolean;
  }): Promise<{
    intent: OnePayPaymentIntent;
    ledgerEntry: LedgerJournalEntry | null;
    receipt: WalletDigitalReceipt | null;
    idempotentReplay: boolean;
  }> {
    return callWalletApi('/onepay/payments', {
      method: 'POST',
      idempotencyKey: payload.idempotencyKey,
      body: JSON.stringify(payload),
    });
  },

  confirmSandboxPayment(intentId: string): Promise<{
    intent: OnePayPaymentIntent;
    ledgerEntry: LedgerJournalEntry;
    receipt: WalletDigitalReceipt;
  }> {
    return callWalletApi(`/onepay/payments/${encodeURIComponent(intentId)}/confirm`, {
      method: 'POST',
    });
  },

  recordTollDebit(payload: {
    amountCop: number;
    referenceCode: string;
    idempotencyKey: string;
    vehiclePlate: string;
    tollName: string;
    channel: string;
    balanceAfterCop: number;
  }): Promise<{
    entry: LedgerJournalEntry;
    receipt: WalletDigitalReceipt;
    idempotentReplay: boolean;
  }> {
    return callWalletApi('/ledger/record-toll', {
      method: 'POST',
      idempotencyKey: payload.idempotencyKey,
      body: JSON.stringify(payload),
    });
  },

  runReconciliation(payload: {
    cutoffDate: string;
    settlementRows: OnePaySettlementRow[];
  }): Promise<{ report: WalletReconciliationReport }> {
    return callWalletApi<{ report: WalletReconciliationReport }>('/reconciliation/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getReceipt(receiptId: string): Promise<{ receipt: WalletDigitalReceipt }> {
    return callWalletApi<{ receipt: WalletDigitalReceipt }>(
      `/receipts/${encodeURIComponent(receiptId)}`,
      { method: 'GET' }
    );
  },
};
