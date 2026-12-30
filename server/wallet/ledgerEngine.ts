import crypto from 'node:crypto';
import type {
  AccountingAccountCode,
  DuplicateAttemptAudit,
  LedgerJournalEntry,
  OnePayChannel,
  OnePayPaymentIntent,
  OnePaySettlementRow,
  WalletBackendSnapshot,
  WalletDigitalReceipt,
  WalletReconciliationItem,
  WalletReconciliationReport,
} from '../../shared/walletTypes';
import { onePayGatewayClient, type OnePayGatewayClient } from './onepayAdapter';

const VALID_CHANNELS = new Set<OnePayChannel>(['PSE', 'NEQUI', 'DAVIPLATA', 'CARD', 'BREB']);
const DUPLICATE_FINGERPRINT_WINDOW_MS = 90_000; // 90 segundos ventana anti-cobro duplicado
const RAW_PAN_PATTERN = /\b(?:\d[ -]*?){13,19}\b/;

interface UserWalletStore {
  ownerUid: string;
  runningBalanceCop: number;
  sequence: number;
  intents: Map<string, OnePayPaymentIntent>; // key: intentId
  intentByIdempotency: Map<string, string>; // key: idempotencyKey -> intentId
  entries: LedgerJournalEntry[];
  entryByIdempotency: Map<string, LedgerJournalEntry>;
  entryByReference: Map<string, LedgerJournalEntry>;
  receipts: Map<string, WalletDigitalReceipt>;
  reconciliations: WalletReconciliationReport[];
  duplicateBlocks: DuplicateAttemptAudit[];
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36).toUpperCase()}_${crypto
    .randomBytes(4)
    .toString('hex')
    .toUpperCase()}`;
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function sanitizeChannel(raw: unknown): OnePayChannel {
  const val = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!VALID_CHANNELS.has(val as OnePayChannel)) {
    throw new Error('Medio de pago OnePay inválido. Usa PSE, NEQUI, DAVIPLATA, CARD o BREB.');
  }
  return val as OnePayChannel;
}

function sanitizeAmountCop(raw: unknown, min = 1000, max = 50_000_000): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new Error(`Monto inválido. Debe estar entre $${min.toLocaleString('es-CO')} y $${max.toLocaleString('es-CO')} COP.`);
  }
  return Math.round(n);
}

function sanitizeCleanText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, maxLen);
  if (RAW_PAN_PATTERN.test(trimmed)) {
    throw new Error(
      'Por protección PCI-DSS no se permite enviar números completos de tarjeta al servidor. Usa tokenización segura de OnePay Elements.'
    );
  }
  return trimmed;
}

function buildMaskedInstrument(method: OnePayChannel, hintRaw?: unknown): string {
  const hint = typeof hintRaw === 'string' ? hintRaw.replace(/[^a-zA-Z0-9\s·•-]/g, '').trim().slice(0, 28) : '';
  if (hint && RAW_PAN_PATTERN.test(hint)) {
    throw new Error('Los números completos de tarjeta no se aceptan en texto plano (PCI-DSS).');
  }
  if (hint) return hint;
  switch (method) {
    case 'PSE':
      return 'PSE · Débito bancario protegido';
    case 'NEQUI':
      return 'Nequi · Token móvil verificado';
    case 'DAVIPLATA':
      return 'Daviplata · Token móvil verificado';
    case 'CARD':
      return 'Tarjeta · Tokenizada OnePay Elements';
    case 'BREB':
      return 'Bre-B · Transferencia inmediata';
  }
}

export class WalletFinancialLedgerEngine {
  private readonly gateway: OnePayGatewayClient;
  private readonly stores = new Map<string, UserWalletStore>();
  private readonly processedWebhookEvents = new Set<string>();

  constructor(gateway: OnePayGatewayClient = onePayGatewayClient) {
    this.gateway = gateway;
  }

  private getOrCreateStore(ownerUid: string): UserWalletStore {
    let store = this.stores.get(ownerUid);
    if (!store) {
      store = {
        ownerUid,
        runningBalanceCop: 0,
        sequence: 0,
        intents: new Map(),
        intentByIdempotency: new Map(),
        entries: [],
        entryByIdempotency: new Map(),
        entryByReference: new Map(),
        receipts: new Map(),
        reconciliations: [],
        duplicateBlocks: [],
      };
      this.stores.set(ownerUid, store);
    }
    return store;
  }

  /**
   * Verifica criptográficamente la cadena SHA-256 completa del libro contable del titular.
   */
  verifyLedgerHashChain(store: UserWalletStore): boolean {
    // entries están ordenados descendente (más reciente primero), verificamos cronológicamente
    const chronological = [...store.entries].reverse();
    let expectedPrev = 'GENESIS_TROPASS_LEDGER_V1';
    for (const entry of chronological) {
      if (entry.previousHash !== expectedPrev) return false;
      const recomputed = sha256Hex(
        [
          entry.previousHash,
          entry.entryId,
          entry.sequenceNumber,
          entry.ownerUid,
          entry.debitAccount,
          entry.creditAccount,
          entry.amountCop,
          entry.referenceCode,
          entry.createdAtIso,
        ].join('|')
      );
      if (recomputed !== entry.entryHash) return false;
      expectedPrev = entry.entryHash;
    }
    return true;
  }

  getSnapshot(ownerUid: string): WalletBackendSnapshot {
    const store = this.getOrCreateStore(ownerUid);
    let totalCreditsCop = 0;
    let totalDebitsCop = 0;
    let unreconciledCount = 0;

    for (const e of store.entries) {
      if (e.eventType === 'RECHARGE' || e.eventType === 'AUTO_RECHARGE' || e.eventType === 'REFUND') {
        totalCreditsCop += e.amountCop;
      } else {
        totalDebitsCop += e.amountCop;
      }
      if (e.reconciliationStatus !== 'RECONCILED') {
        unreconciledCount += 1;
      }
    }

    return {
      gateway: this.gateway.getStatus(),
      ownerUid,
      ledgerIntegrityValid: this.verifyLedgerHashChain(store),
      ledgerSummary: {
        totalEntries: store.entries.length,
        totalCreditsCop,
        totalDebitsCop,
        netLedgerBalanceCop: totalCreditsCop - totalDebitsCop,
        unreconciledCount,
      },
      paymentIntents: Array.from(store.intents.values()).sort((a, b) =>
        b.createdAtIso.localeCompare(a.createdAtIso)
      ),
      ledgerEntries: [...store.entries],
      receipts: Array.from(store.receipts.values()).sort((a, b) =>
        b.issuedAtIso.localeCompare(a.issuedAtIso)
      ),
      reconciliations: [...store.reconciliations],
      duplicateBlocks: [...store.duplicateBlocks],
    };
  }

  /**
   * Sincroniza de forma idempotente transacciones existentes en Firestore hacia el libro contable
   * para mantener trazabilidad completa y permitir conciliación inmediata.
   */
  syncExistingTransactions(
    ownerUid: string,
    items: Array<{
      referenceCode?: unknown;
      type?: unknown;
      direction?: unknown;
      amount?: unknown;
      balanceAfter?: unknown;
      title?: unknown;
      paymentMethod?: unknown;
      vehiclePlate?: unknown;
      createdAtIso?: unknown;
    }>
  ): { syncedCount: number } {
    if (!Array.isArray(items)) return { syncedCount: 0 };
    const store = this.getOrCreateStore(ownerUid);
    let syncedCount = 0;

    const ordered = [...items].slice(0, 60).reverse();
    for (const item of ordered) {
      const ref = sanitizeCleanText(item.referenceCode, 40);
      if (!ref || store.entryByReference.has(ref)) continue;

      const amount = Number(item.amount);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 50_000_000) continue;

      const rawType = typeof item.type === 'string' ? item.type : 'RECHARGE';
      const eventType: LedgerJournalEntry['eventType'] =
        rawType === 'AUTO_RECHARGE'
          ? 'AUTO_RECHARGE'
          : rawType === 'TOLL' || rawType === 'MOBILITY'
            ? 'TOLL_DEBIT'
            : 'RECHARGE';

      const channel = sanitizeCleanText(item.paymentMethod, 24, 'PSE');
      const plate = sanitizeCleanText(item.vehiclePlate, 10, '');
      const title = sanitizeCleanText(item.title, 120, 'Movimiento TroPass');
      const createdAtIso =
        typeof item.createdAtIso === 'string' && !Number.isNaN(Date.parse(item.createdAtIso))
          ? new Date(item.createdAtIso).toISOString()
          : new Date().toISOString();

      this.appendJournalEntry(store, {
        eventType,
        referenceCode: ref,
        idempotencyKey: `SYNC-${ref}`,
        amountCop: Math.round(amount),
        channel,
        maskedInstrument: `${channel} · Verificado`,
        vehiclePlate: plate,
        description: title,
        onePayPaymentId: null,
        createdAtIso,
        overrideRunningBalance:
          typeof item.balanceAfter === 'number' && Number.isFinite(item.balanceAfter)
            ? Math.round(item.balanceAfter)
            : undefined,
      });
      syncedCount += 1;
    }

    return { syncedCount };
  }

  private appendJournalEntry(
    store: UserWalletStore,
    params: {
      eventType: LedgerJournalEntry['eventType'];
      referenceCode: string;
      idempotencyKey: string;
      amountCop: number;
      channel: string;
      maskedInstrument: string;
      vehiclePlate: string;
      description: string;
      onePayPaymentId: string | null;
      createdAtIso?: string;
      overrideRunningBalance?: number;
    }
  ): { entry: LedgerJournalEntry; receipt: WalletDigitalReceipt } {
    const isCredit =
      params.eventType === 'RECHARGE' ||
      params.eventType === 'AUTO_RECHARGE' ||
      params.eventType === 'REFUND';

    let debitAccount: AccountingAccountCode;
    let creditAccount: AccountingAccountCode;

    if (params.eventType === 'RECHARGE' || params.eventType === 'AUTO_RECHARGE') {
      debitAccount = '1105-CAJA-ONEPAY';
      creditAccount = '2805-BILLETERA-USUARIOS';
    } else if (params.eventType === 'TOLL_DEBIT') {
      debitAccount = '2805-BILLETERA-USUARIOS';
      creditAccount = '4105-RECAUDO-PEAJES';
    } else {
      debitAccount = '2335-AJUSTES-DEVOLUCIONES';
      creditAccount = '2805-BILLETERA-USUARIOS';
    }

    const nextBalance =
      params.overrideRunningBalance !== undefined
        ? params.overrideRunningBalance
        : Math.max(
            0,
            store.runningBalanceCop + (isCredit ? params.amountCop : -params.amountCop)
          );
    store.runningBalanceCop = nextBalance;
    store.sequence += 1;

    const createdAtIso = params.createdAtIso || new Date().toISOString();
    const previousHash =
      store.entries.length > 0 ? store.entries[0].entryHash : 'GENESIS_TROPASS_LEDGER_V1';
    const entryId = makeId('LDG');
    const receiptId = makeId('RCP');

    const fingerprintHash = sha256Hex(
      `${store.ownerUid}|${params.eventType}|${params.amountCop}|${params.channel}|${params.vehiclePlate}`
    ).slice(0, 24);

    const entryHash = sha256Hex(
      [
        previousHash,
        entryId,
        store.sequence,
        store.ownerUid,
        debitAccount,
        creditAccount,
        params.amountCop,
        params.referenceCode,
        createdAtIso,
      ].join('|')
    );

    const entry: LedgerJournalEntry = {
      entryId,
      sequenceNumber: store.sequence,
      ownerUid: store.ownerUid,
      eventType: params.eventType,
      referenceCode: params.referenceCode,
      idempotencyKey: params.idempotencyKey,
      fingerprintHash,
      debitAccount,
      creditAccount,
      amountCop: params.amountCop,
      currency: 'COP',
      runningBalanceCop: nextBalance,
      channel: params.channel,
      maskedInstrument: params.maskedInstrument,
      vehiclePlate: params.vehiclePlate,
      description: params.description,
      reconciliationStatus: 'UNRECONCILED',
      reconciliationId: null,
      previousHash,
      entryHash,
      receiptId,
      createdAtIso,
    };

    const folio = `TP-REC-${String(store.sequence).padStart(6, '0')}`;
    const verificationDigestSha256 = sha256Hex(
      `${folio}|${entryHash}|${params.referenceCode}|${params.amountCop}|${createdAtIso}`
    );

    const receipt: WalletDigitalReceipt = {
      receiptId,
      folio,
      ownerUid: store.ownerUid,
      referenceCode: params.referenceCode,
      onePayPaymentId: params.onePayPaymentId,
      entryId,
      eventType: params.eventType,
      title: params.description,
      amountCop: params.amountCop,
      currency: 'COP',
      balanceAfterCop: nextBalance,
      channel: params.channel,
      maskedInstrument: params.maskedInstrument,
      vehiclePlate: params.vehiclePlate,
      debitAccount,
      creditAccount,
      verificationDigestSha256,
      issuedAtIso: createdAtIso,
    };

    store.entries.unshift(entry);
    store.entryByIdempotency.set(params.idempotencyKey, entry);
    store.entryByReference.set(params.referenceCode, entry);
    store.receipts.set(receiptId, receipt);

    return { entry, receipt };
  }

  /**
   * 1. Crear intención de pago OnePay con prevención estricta de cobros duplicados (x-idempotency + ventana)
   */
  async createOnePayPaymentIntent(
    ownerUid: string,
    body: {
      amountCop?: unknown;
      method?: unknown;
      title?: unknown;
      idempotencyKey?: unknown;
      maskedInstrument?: unknown;
      email?: unknown;
      phone?: unknown;
      isAutoRecharge?: unknown;
      autoConfirmInSandbox?: unknown;
    }
  ): Promise<{
    intent: OnePayPaymentIntent;
    ledgerEntry: LedgerJournalEntry | null;
    receipt: WalletDigitalReceipt | null;
    idempotentReplay: boolean;
  }> {
    const store = this.getOrCreateStore(ownerUid);
    const amountCop = sanitizeAmountCop(body.amountCop, 10_000, 50_000_000);
    const method = sanitizeChannel(body.method);
    const title = sanitizeCleanText(body.title, 100, `Recarga billetera TroPass (${method})`);
    const maskedInstrument = buildMaskedInstrument(method, body.maskedInstrument);
    const isAutoRecharge = Boolean(body.isAutoRecharge);

    const rawIdem = sanitizeCleanText(body.idempotencyKey, 80);
    const idempotencyKey =
      rawIdem && /^[A-Za-z0-9_-]{6,80}$/.test(rawIdem) ? rawIdem : makeId('IDEM');

    // Capa 1 de prevención de duplicados: clave x-idempotency
    const existingIntentId = store.intentByIdempotency.get(idempotencyKey);
    if (existingIntentId) {
      const existing = store.intents.get(existingIntentId)!;
      const existingEntry = store.entryByIdempotency.get(idempotencyKey) || null;
      const existingReceipt = existingEntry ? store.receipts.get(existingEntry.receiptId) || null : null;

      store.duplicateBlocks.unshift({
        blockedAtIso: new Date().toISOString(),
        reason: 'IDEMPOTENCY_KEY_REPLAY',
        idempotencyKey,
        referenceCode: existing.reference,
        amountCop: existing.amountCop,
        detail: `Solicitud repetida con clave x-idempotency ${idempotencyKey} devuelta sin doble cobro.`,
      });

      return {
        intent: { ...existing, idempotentReplay: true },
        ledgerEntry: existingEntry,
        receipt: existingReceipt,
        idempotentReplay: true,
      };
    }

    // Capa 2 de prevención de duplicados: huella financiera en ventana de 90 segundos
    const fingerprint = sha256Hex(
      `${ownerUid}|${isAutoRecharge ? 'AUTO_RECHARGE' : 'RECHARGE'}|${amountCop}|${method}|`
    ).slice(0, 24);
    const nowMs = Date.now();
    const recentSameFingerprint = store.entries.find(
      (e) =>
        e.fingerprintHash === fingerprint &&
        nowMs - Date.parse(e.createdAtIso) <= DUPLICATE_FINGERPRINT_WINDOW_MS
    );

    if (recentSameFingerprint && !rawIdem.startsWith('FORCE-')) {
      store.duplicateBlocks.unshift({
        blockedAtIso: new Date().toISOString(),
        reason: 'FINGERPRINT_WINDOW_BLOCKED',
        idempotencyKey,
        referenceCode: recentSameFingerprint.referenceCode,
        amountCop,
        detail: `Cobro idéntico de $${amountCop.toLocaleString('es-CO')} vía ${method} bloqueado dentro de ventana anti-duplicidad (90 s).`,
      });
      throw new Error(
        `Prevención de cobro duplicado: ya existe una recarga reciente de $${amountCop.toLocaleString('es-CO')} vía ${method} (${recentSameFingerprint.referenceCode}). Espera 90 segundos o cambia el monto.`
      );
    }

    const reference = `OP-${method}-${Date.now().toString(36).toUpperCase().slice(-5)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const email = sanitizeCleanText(body.email, 120);
    const phone = sanitizeCleanText(body.phone, 20);

    const providerRes = await this.gateway.createPayment({
      amountCop,
      title,
      reference,
      idempotencyKey,
      method,
      email: email || undefined,
      phone: phone || undefined,
    });

    const nowIso = new Date().toISOString();
    const intent: OnePayPaymentIntent = {
      intentId: makeId('INT'),
      onePayPaymentId: providerRes.onePayPaymentId,
      ownerUid,
      idempotencyKey,
      reference,
      amountCop,
      currency: 'COP',
      method,
      maskedInstrument,
      title,
      status: providerRes.status,
      checkoutUrl: providerRes.checkoutUrl,
      allows: this.gateway.buildAllowsMap(method),
      isAutoRecharge,
      idempotentReplay: providerRes.idempotentReplay,
      createdAtIso: nowIso,
      confirmedAtIso: providerRes.status === 'APPROVED' ? nowIso : null,
    };

    store.intents.set(intent.intentId, intent);
    store.intentByIdempotency.set(idempotencyKey, intent.intentId);

    let ledgerEntry: LedgerJournalEntry | null = null;
    let receipt: WalletDigitalReceipt | null = null;

    // En modo Sandbox Simulator, si autoConfirmInSandbox=true, confirma el asiento inmediatamente
    const shouldConfirm =
      providerRes.status === 'APPROVED' ||
      (this.gateway.getMode() === 'SANDBOX_SIMULATOR' && body.autoConfirmInSandbox !== false);

    if (shouldConfirm) {
      const confirmed = this.confirmPaymentIntentInternal(store, intent);
      ledgerEntry = confirmed.entry;
      receipt = confirmed.receipt;
    }

    return {
      intent,
      ledgerEntry,
      receipt,
      idempotentReplay: providerRes.idempotentReplay,
    };
  }

  private confirmPaymentIntentInternal(
    store: UserWalletStore,
    intent: OnePayPaymentIntent
  ): { entry: LedgerJournalEntry; receipt: WalletDigitalReceipt } {
    const existingEntry = store.entryByIdempotency.get(intent.idempotencyKey);
    if (existingEntry) {
      return {
        entry: existingEntry,
        receipt: store.receipts.get(existingEntry.receiptId)!,
      };
    }

    intent.status = 'APPROVED';
    intent.confirmedAtIso = new Date().toISOString();

    return this.appendJournalEntry(store, {
      eventType: intent.isAutoRecharge ? 'AUTO_RECHARGE' : 'RECHARGE',
      referenceCode: intent.reference,
      idempotencyKey: intent.idempotencyKey,
      amountCop: intent.amountCop,
      channel: `ONEPAY_${intent.method}`,
      maskedInstrument: intent.maskedInstrument,
      vehiclePlate: '',
      description: intent.title,
      onePayPaymentId: intent.onePayPaymentId,
    });
  }

  /**
   * Confirmación controlada solo en modo Sandbox Simulator (en LIVE solo procede vía Webhook firmado).
   */
  confirmSandboxIntent(
    ownerUid: string,
    intentId: string
  ): { intent: OnePayPaymentIntent; ledgerEntry: LedgerJournalEntry; receipt: WalletDigitalReceipt } {
    if (this.gateway.getMode() === 'ONEPAY_LIVE_API') {
      throw new Error(
        'En modo OnePay productivo, las recargas únicamente se confirman mediante webhook firmado de OnePay.'
      );
    }
    const store = this.getOrCreateStore(ownerUid);
    const intent = store.intents.get(intentId);
    if (!intent || intent.ownerUid !== ownerUid) {
      throw new Error('Intención de pago OnePay no encontrada.');
    }
    const { entry, receipt } = this.confirmPaymentIntentInternal(store, intent);
    return { intent, ledgerEntry: entry, receipt };
  }

  /**
   * 2. Recepción de webhook firmado de OnePay (idempotente ante reintentos automáticos)
   */
  handleVerifiedWebhookEvent(payload: {
    id?: unknown;
    event?: unknown;
    data?: {
      id?: unknown;
      reference?: unknown;
      status?: unknown;
    };
  }): { processed: boolean; duplicateEvent: boolean; status: string } {
    const eventId = sanitizeCleanText(payload.id, 80, makeId('WH'));
    if (this.processedWebhookEvents.has(eventId)) {
      return { processed: false, duplicateEvent: true, status: 'ALREADY_PROCESSED' };
    }

    const eventType = sanitizeCleanText(payload.event, 60).toLowerCase();
    const ref = sanitizeCleanText(payload.data?.reference, 60);
    const paymentId = sanitizeCleanText(payload.data?.id, 80);

    for (const store of this.stores.values()) {
      for (const intent of store.intents.values()) {
        if ((ref && intent.reference === ref) || (paymentId && intent.onePayPaymentId === paymentId)) {
          if (eventType === 'payment.approved' || eventType === 'charge.paid') {
            this.confirmPaymentIntentInternal(store, intent);
          } else if (eventType === 'payment.rejected' || eventType === 'payment.failed') {
            intent.status = 'REJECTED';
          }
          this.processedWebhookEvents.add(eventId);
          return { processed: true, duplicateEvent: false, status: intent.status };
        }
      }
    }

    this.processedWebhookEvents.add(eventId);
    return { processed: true, duplicateEvent: false, status: 'UNMATCHED_REFERENCE' };
  }

  /**
   * 3. Registro contable de débito de peaje con prevención de doble cobro
   */
  recordTollDebit(
    ownerUid: string,
    body: {
      amountCop?: unknown;
      referenceCode?: unknown;
      idempotencyKey?: unknown;
      vehiclePlate?: unknown;
      tollName?: unknown;
      channel?: unknown;
      balanceAfterCop?: unknown;
    }
  ): { entry: LedgerJournalEntry; receipt: WalletDigitalReceipt; idempotentReplay: boolean } {
    const store = this.getOrCreateStore(ownerUid);
    const amountCop = sanitizeAmountCop(body.amountCop, 100, 10_000_000);
    const referenceCode = sanitizeCleanText(body.referenceCode, 40) || makeId('PJ');
    const idempotencyKey = sanitizeCleanText(body.idempotencyKey, 80) || `TOLL-${referenceCode}`;
    const plate = sanitizeCleanText(body.vehiclePlate, 10).toUpperCase();
    const tollName = sanitizeCleanText(body.tollName, 120, 'Peaje electrónico TroPass');
    const channel = sanitizeCleanText(body.channel, 24, 'WALLET_QR');

    const existing = store.entryByIdempotency.get(idempotencyKey) || store.entryByReference.get(referenceCode);
    if (existing) {
      store.duplicateBlocks.unshift({
        blockedAtIso: new Date().toISOString(),
        reason: 'IDEMPOTENCY_KEY_REPLAY',
        idempotencyKey,
        referenceCode: existing.referenceCode,
        amountCop: existing.amountCop,
        detail: `Débito de peaje repetido (${existing.referenceCode}) evitado por idempotencia.`,
      });
      return {
        entry: existing,
        receipt: store.receipts.get(existing.receiptId)!,
        idempotentReplay: true,
      };
    }

    const { entry, receipt } = this.appendJournalEntry(store, {
      eventType: 'TOLL_DEBIT',
      referenceCode,
      idempotencyKey,
      amountCop,
      channel,
      maskedInstrument: plate ? `Billetera TroPass · ${plate}` : 'Billetera TroPass',
      vehiclePlate: plate,
      description: tollName,
      onePayPaymentId: null,
      overrideRunningBalance:
        typeof body.balanceAfterCop === 'number' && Number.isFinite(body.balanceAfterCop)
          ? Math.round(body.balanceAfterCop)
          : undefined,
    });

    return { entry, receipt, idempotentReplay: false };
  }

  /**
   * 4. Conciliación financiera entre el libro contable TroPass y el archivo de liquidación OnePay
   */
  runOnePayReconciliation(
    ownerUid: string,
    body: {
      cutoffDate?: unknown;
      settlementRows?: unknown;
    }
  ): WalletReconciliationReport {
    const store = this.getOrCreateStore(ownerUid);
    const cutoffDate =
      typeof body.cutoffDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.cutoffDate)
        ? body.cutoffDate
        : new Date().toISOString().slice(0, 10);

    if (!Array.isArray(body.settlementRows) || body.settlementRows.length > 500) {
      throw new Error('El lote de liquidación OnePay debe ser un arreglo de hasta 500 registros.');
    }

    const sanitizedRows: OnePaySettlementRow[] = body.settlementRows.map((row: unknown) => {
      const r = (row || {}) as Record<string, unknown>;
      return {
        reference: sanitizeCleanText(r.reference, 60),
        onePayPaymentId: sanitizeCleanText(r.onePayPaymentId, 80),
        amountCop: sanitizeAmountCop(r.amountCop, 0, 50_000_000),
        gatewayFeeCop: sanitizeAmountCop(r.gatewayFeeCop ?? 0, 0, 5_000_000),
        status: r.status === 'REJECTED' ? 'REJECTED' : 'APPROVED',
        settledAtIso:
          typeof r.settledAtIso === 'string' && !Number.isNaN(Date.parse(r.settledAtIso))
            ? new Date(r.settledAtIso).toISOString()
            : new Date().toISOString(),
      };
    });

    const ledgerCredits = store.entries.filter(
      (e) => e.eventType === 'RECHARGE' || e.eventType === 'AUTO_RECHARGE'
    );
    const ledgerByRef = new Map<string, LedgerJournalEntry>();
    ledgerCredits.forEach((e) => ledgerByRef.set(e.referenceCode, e));

    const reconciliationId = makeId('WCONC');
    const seenRefs = new Set<string>();
    const items: WalletReconciliationItem[] = [];

    for (const row of sanitizedRows) {
      if (row.status !== 'APPROVED') continue;

      if (seenRefs.has(row.reference)) {
        items.push({
          reference: row.reference,
          onePayPaymentId: row.onePayPaymentId,
          gatewayAmountCop: row.amountCop,
          ledgerAmountCop: 0,
          gatewayFeeCop: row.gatewayFeeCop,
          varianceCop: row.amountCop,
          matchStatus: 'DUPLICATE_IN_GATEWAY',
          note: 'Referencia duplicada en archivo de liquidación OnePay.',
        });
        continue;
      }
      seenRefs.add(row.reference);

      const ledgerEntry = ledgerByRef.get(row.reference);
      if (!ledgerEntry) {
        items.push({
          reference: row.reference,
          onePayPaymentId: row.onePayPaymentId,
          gatewayAmountCop: row.amountCop,
          ledgerAmountCop: 0,
          gatewayFeeCop: row.gatewayFeeCop,
          varianceCop: row.amountCop,
          matchStatus: 'MISSING_IN_LEDGER',
          note: 'Pago liquidado por OnePay sin asiento en el libro contable TroPass.',
        });
        continue;
      }

      const variance = row.amountCop - ledgerEntry.amountCop;
      ledgerEntry.reconciliationId = reconciliationId;

      if (variance === 0) {
        ledgerEntry.reconciliationStatus = 'RECONCILED';
        items.push({
          reference: row.reference,
          onePayPaymentId: row.onePayPaymentId,
          gatewayAmountCop: row.amountCop,
          ledgerAmountCop: ledgerEntry.amountCop,
          gatewayFeeCop: row.gatewayFeeCop,
          varianceCop: 0,
          matchStatus: 'MATCHED',
          note: 'Conciliado exacto entre cuenta 1105-CAJA-ONEPAY y liquidación OnePay.',
        });
      } else {
        ledgerEntry.reconciliationStatus = 'DISCREPANCY';
        items.push({
          reference: row.reference,
          onePayPaymentId: row.onePayPaymentId,
          gatewayAmountCop: row.amountCop,
          ledgerAmountCop: ledgerEntry.amountCop,
          gatewayFeeCop: row.gatewayFeeCop,
          varianceCop: variance,
          matchStatus: 'AMOUNT_VARIANCE',
          note: 'Diferencia de monto entre pasarela y asiento contable. Revisar comisión o ajuste.',
        });
      }
    }

    for (const entry of ledgerCredits) {
      if (!seenRefs.has(entry.referenceCode)) {
        entry.reconciliationStatus = 'DISCREPANCY';
        items.push({
          reference: entry.referenceCode,
          onePayPaymentId: 'NO_REPORTADO',
          gatewayAmountCop: 0,
          ledgerAmountCop: entry.amountCop,
          gatewayFeeCop: 0,
          varianceCop: -entry.amountCop,
          matchStatus: 'MISSING_IN_GATEWAY',
          note: 'Asiento acreditado en TroPass aún pendiente en dispersión bancaria de OnePay.',
        });
      }
    }

    const matchedCount = items.filter((i) => i.matchStatus === 'MATCHED').length;
    const discrepancyCount = items.length - matchedCount;
    const totalGatewayGrossCop = sanitizedRows
      .filter((r) => r.status === 'APPROVED')
      .reduce((s, r) => s + r.amountCop, 0);
    const totalGatewayFeesCop = sanitizedRows
      .filter((r) => r.status === 'APPROVED')
      .reduce((s, r) => s + r.gatewayFeeCop, 0);
    const totalLedgerCreditsCop = ledgerCredits.reduce((s, e) => s + e.amountCop, 0);

    const report: WalletReconciliationReport = {
      reconciliationId,
      ownerUid,
      provider: 'ONEPAY_COLOMBIA',
      cutoffDate,
      executedAtIso: new Date().toISOString(),
      matchedCount,
      discrepancyCount,
      totalGatewayGrossCop,
      totalGatewayFeesCop,
      totalGatewayNetCop: Math.max(0, totalGatewayGrossCop - totalGatewayFeesCop),
      totalLedgerCreditsCop,
      netVarianceCop: totalGatewayGrossCop - totalLedgerCreditsCop,
      status: discrepancyCount === 0 ? 'CONCILIATED' : 'CONCILIATED_WITH_DISCREPANCIES',
      items,
    };

    store.reconciliations.unshift(report);
    return report;
  }

  getReceipt(ownerUid: string, receiptId: string): WalletDigitalReceipt {
    const store = this.getOrCreateStore(ownerUid);
    const receipt = store.receipts.get(receiptId);
    if (!receipt || receipt.ownerUid !== ownerUid) {
      throw new Error('Comprobante digital no encontrado.');
    }
    return receipt;
  }
}

export const walletLedgerEngine = new WalletFinancialLedgerEngine();
