/**
 * Contratos compartidos de la Billetera Digital TroPass, Libro Contable (Partida Doble),
 * Conciliación Financiera, Comprobantes e Integración Oficial OnePay Colombia (v1).
 */

export type OnePayEnvironmentMode = 'SANDBOX_SIMULATOR' | 'ONEPAY_TEST_API' | 'ONEPAY_LIVE_API';

export type OnePayChannel = 'PSE' | 'NEQUI' | 'DAVIPLATA' | 'CARD' | 'BREB';

export type OnePayPaymentStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';

export interface OnePayGatewayStatus {
  mode: OnePayEnvironmentMode;
  apiBaseUrl: string;
  secretKeyConfigured: boolean;
  webhookSecretConfigured: boolean;
  supportedMethods: OnePayChannel[];
  capabilities: {
    nativeIdempotencyHeader: string;
    pciDssLevel1Elements: boolean;
    signedWebhooks: boolean;
    whatsappAndEmailLinks: boolean;
    recurringTokenizationReady: boolean;
  };
  note: string;
}

export interface OnePayPaymentIntent {
  intentId: string;
  onePayPaymentId: string;
  ownerUid: string;
  idempotencyKey: string;
  reference: string;
  amountCop: number;
  currency: 'COP';
  method: OnePayChannel;
  maskedInstrument: string;
  title: string;
  status: OnePayPaymentStatus;
  checkoutUrl: string | null;
  allows: {
    cards: boolean;
    pse: boolean;
    wallets: boolean;
    breb: boolean;
  };
  isAutoRecharge: boolean;
  idempotentReplay: boolean;
  createdAtIso: string;
  confirmedAtIso: string | null;
}

export type AccountingAccountCode =
  | '1105-CAJA-ONEPAY'
  | '1110-PASARELA-TRANSITO'
  | '2805-BILLETERA-USUARIOS'
  | '4105-RECAUDO-PEAJES'
  | '2335-AJUSTES-DEVOLUCIONES';

export type LedgerReconciliationStatus = 'UNRECONCILED' | 'RECONCILED' | 'DISCREPANCY';

export interface LedgerJournalEntry {
  entryId: string;
  sequenceNumber: number;
  ownerUid: string;
  eventType: 'RECHARGE' | 'AUTO_RECHARGE' | 'TOLL_DEBIT' | 'REFUND';
  referenceCode: string;
  idempotencyKey: string;
  fingerprintHash: string;
  debitAccount: AccountingAccountCode;
  creditAccount: AccountingAccountCode;
  amountCop: number;
  currency: 'COP';
  runningBalanceCop: number;
  channel: string;
  maskedInstrument: string;
  vehiclePlate: string;
  description: string;
  reconciliationStatus: LedgerReconciliationStatus;
  reconciliationId: string | null;
  previousHash: string;
  entryHash: string;
  receiptId: string;
  createdAtIso: string;
}

export interface WalletDigitalReceipt {
  receiptId: string;
  folio: string;
  ownerUid: string;
  referenceCode: string;
  onePayPaymentId: string | null;
  entryId: string;
  eventType: LedgerJournalEntry['eventType'];
  title: string;
  amountCop: number;
  currency: 'COP';
  balanceAfterCop: number;
  channel: string;
  maskedInstrument: string;
  vehiclePlate: string;
  debitAccount: AccountingAccountCode;
  creditAccount: AccountingAccountCode;
  verificationDigestSha256: string;
  issuedAtIso: string;
}

export interface OnePaySettlementRow {
  reference: string;
  onePayPaymentId: string;
  amountCop: number;
  gatewayFeeCop: number;
  status: 'APPROVED' | 'REJECTED';
  settledAtIso: string;
}

export type WalletReconMatchStatus =
  | 'MATCHED'
  | 'AMOUNT_VARIANCE'
  | 'MISSING_IN_LEDGER'
  | 'MISSING_IN_GATEWAY'
  | 'DUPLICATE_IN_GATEWAY';

export interface WalletReconciliationItem {
  reference: string;
  onePayPaymentId: string;
  gatewayAmountCop: number;
  ledgerAmountCop: number;
  gatewayFeeCop: number;
  varianceCop: number;
  matchStatus: WalletReconMatchStatus;
  note: string;
}

export interface WalletReconciliationReport {
  reconciliationId: string;
  ownerUid: string;
  provider: 'ONEPAY_COLOMBIA';
  cutoffDate: string;
  executedAtIso: string;
  matchedCount: number;
  discrepancyCount: number;
  totalGatewayGrossCop: number;
  totalGatewayFeesCop: number;
  totalGatewayNetCop: number;
  totalLedgerCreditsCop: number;
  netVarianceCop: number;
  status: 'CONCILIATED' | 'CONCILIATED_WITH_DISCREPANCIES';
  items: WalletReconciliationItem[];
}

export interface DuplicateAttemptAudit {
  blockedAtIso: string;
  reason: 'IDEMPOTENCY_KEY_REPLAY' | 'FINGERPRINT_WINDOW_BLOCKED';
  idempotencyKey: string;
  referenceCode: string;
  amountCop: number;
  detail: string;
}

export interface WalletBackendSnapshot {
  gateway: OnePayGatewayStatus;
  ownerUid: string;
  ledgerIntegrityValid: boolean;
  ledgerSummary: {
    totalEntries: number;
    totalCreditsCop: number;
    totalDebitsCop: number;
    netLedgerBalanceCop: number;
    unreconciledCount: number;
  };
  paymentIntents: OnePayPaymentIntent[];
  ledgerEntries: LedgerJournalEntry[];
  receipts: WalletDigitalReceipt[];
  reconciliations: WalletReconciliationReport[];
  duplicateBlocks: DuplicateAttemptAudit[];
}
