import crypto from 'node:crypto';
import {
  IPREV_NORMATIVE_REFERENCES,
  type IpRevAccountModality,
  type IpRevBalanceQueryRequest,
  type IpRevBalanceQueryResponse,
  type IpRevChargeValidationRequest,
  type IpRevChargeValidationResult,
  type IpRevControlListSnapshot,
  type IpRevControlListState,
  type IpRevDiscrepancyCase,
  type IpRevDiscrepancyType,
  type IpRevIdentificationChannel,
  type IpRevOperatorSettlementRow,
  type IpRevPassageTransaction,
  type IpRevReconciliationItem,
  type IpRevReconciliationReport,
  type IpRevReconciliationRunRequest,
  type IpRevRefundRecord,
  type IpRevSandboxStateSnapshot,
  type IpRevSandboxStationTariff,
  type IpRevTagRecord,
  type IpRevValidationCode,
  type IpRevVehicleBinding,
  type IpRevVehicleCategory,
} from '../../shared/iprevTypes';
import { createIpRevGatewayFromEnv, type IIpRevExternalGateway } from './gatewayAdapter';
import {
  computeIso1800063Crc16,
  IPREV_PATTERNS,
  sanitizeCategory,
  sanitizeChannel,
  sanitizeControlListState,
  sanitizeCopAmount,
  sanitizeDiscrepancyType,
  sanitizeHexId,
  sanitizeModality,
  sanitizePlate,
  sanitizeText,
} from './validators';

/**
 * Estaciones y tarifas de referencia EXCLUSIVAS DEL ENTORNO DE PRUEBAS SANDBOX.
 * En producción, las tarifas oficiales vigentes se consumen exclusivamente del operador autorizado OBIP.
 */
const SANDBOX_CORRIDOR_STATIONS: IpRevSandboxStationTariff[] = [
  {
    stationCode: 'ST-SBX-ANDES',
    stationName: 'Peaje Andes (Sandbox)',
    operatorCode: 'OP-SBX-NORTE',
    operatorName: 'Operador Concesión Norte (Sandbox)',
    corridor: 'Autopista Norte · Bogotá – Chía',
    officialTariffsCop: {
      I: 13400,
      II: 19400,
      III: 31500,
      IV: 42200,
      V: 52300,
      VI: 60300,
      VII: 6000,
    },
  },
  {
    stationCode: 'ST-SBX-CHUSACA',
    stationName: 'Peaje Chusacá (Sandbox)',
    operatorCode: 'OP-SBX-SUR',
    operatorName: 'Operador Vía Sumapaz (Sandbox)',
    corridor: 'Bogotá – Girardot',
    officialTariffsCop: {
      I: 15400,
      II: 22300,
      III: 36200,
      IV: 48500,
      V: 60100,
      VI: 69300,
      VII: 6900,
    },
  },
  {
    stationCode: 'ST-SBX-PALMAS',
    stationName: 'Peaje Túnel de Oriente (Sandbox)',
    operatorCode: 'OP-SBX-ANT',
    operatorName: 'Operador Túnel Aburrá (Sandbox)',
    corridor: 'Medellín – Aeropuerto Rionegro',
    officialTariffsCop: {
      I: 23800,
      II: 34500,
      III: 55900,
      IV: 75000,
      V: 92800,
      VI: 107100,
      VII: 10700,
    },
  },
  {
    stationCode: 'ST-SBX-ESTAMBUL',
    stationName: 'Peaje Estambul (Sandbox)',
    operatorCode: 'OP-SBX-VALLE',
    operatorName: 'Operador Malla Vial Valle (Sandbox)',
    corridor: 'Cali – Palmira',
    officialTariffsCop: {
      I: 14600,
      II: 21200,
      III: 34300,
      IV: 46000,
      V: 56900,
      VI: 65700,
      VII: 6600,
    },
  },
];

const ANTI_PASSBACK_WINDOW_MS = 120_000; // 2 minutos ventana anti-duplicidad en la misma estación

interface UserSandboxWorkspace {
  ownerUid: string;
  sandboxWalletBalanceCop: number;
  listSequenceNumber: number;
  bindings: Map<string, IpRevVehicleBinding>; // key: plate
  tags: Map<string, IpRevTagRecord>; // key: tagId
  transactions: IpRevPassageTransaction[];
  reconciliations: IpRevReconciliationReport[];
  discrepancies: Map<string, IpRevDiscrepancyCase>; // key: discrepancyId
  refunds: IpRevRefundRecord[];
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36).toUpperCase()}_${crypto
    .randomBytes(4)
    .toString('hex')
    .toUpperCase()}`;
}

export class IpRevInteroperabilityEngine {
  private readonly gateway: IIpRevExternalGateway;
  private readonly workspaces = new Map<string, UserSandboxWorkspace>();

  constructor(gateway: IIpRevExternalGateway = createIpRevGatewayFromEnv()) {
    this.gateway = gateway;
  }

  getGatewayStatus() {
    return this.gateway.getStatus();
  }

  getStations(): IpRevSandboxStationTariff[] {
    return SANDBOX_CORRIDOR_STATIONS;
  }

  private getOrCreateWorkspace(ownerUid: string): UserSandboxWorkspace {
    let ws = this.workspaces.get(ownerUid);
    if (!ws) {
      ws = {
        ownerUid,
        sandboxWalletBalanceCop: 150000, // Saldo inicial de pruebas en entorno sandbox independiente
        listSequenceNumber: 1,
        bindings: new Map(),
        tags: new Map(),
        transactions: [],
        reconciliations: [],
        discrepancies: new Map(),
        refunds: [],
      };
      this.workspaces.set(ownerUid, ws);
    }
    return ws;
  }

  resetWorkspace(ownerUid: string): IpRevSandboxStateSnapshot {
    this.workspaces.delete(ownerUid);
    return this.getSnapshot(ownerUid);
  }

  getSnapshot(ownerUid: string): IpRevSandboxStateSnapshot {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const gw = this.gateway.getStatus();
    return {
      environment: gw.mode,
      externalGatewayConfigured: gw.externalGatewayConfigured,
      ownerUid,
      sandboxWalletBalanceCop: ws.sandboxWalletBalanceCop,
      normativeReferences: IPREV_NORMATIVE_REFERENCES,
      stations: SANDBOX_CORRIDOR_STATIONS,
      bindings: Array.from(ws.bindings.values()),
      tags: Array.from(ws.tags.values()),
      transactions: [...ws.transactions],
      reconciliations: [...ws.reconciliations],
      discrepancies: Array.from(ws.discrepancies.values()),
      refunds: [...ws.refunds],
    };
  }

  topUpSandboxBalance(ownerUid: string, rawAmount: unknown): { balanceCop: number } {
    const amount = sanitizeCopAmount(rawAmount, 'Monto de recarga sandbox', 10000, 10_000_000);
    const ws = this.getOrCreateWorkspace(ownerUid);
    ws.sandboxWalletBalanceCop = Math.min(100_000_000, ws.sandboxWalletBalanceCop + amount);
    return { balanceCop: ws.sandboxWalletBalanceCop };
  }

  /**
   * 1. Registro y vinculación vehicular IP/REV (Intermediador)
   */
  bindVehicle(
    ownerUid: string,
    body: {
      plate?: unknown;
      category?: unknown;
      credentialCode?: unknown;
      modality?: unknown;
      alprReady?: unknown;
    }
  ): IpRevVehicleBinding {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const plate = sanitizePlate(body.plate);
    const category = sanitizeCategory(body.category);
    const modality = sanitizeModality(body.modality);
    const alprReady = Boolean(body.alprReady);

    const rawCred = sanitizeText(body.credentialCode, 24).toUpperCase();
    const credentialCode =
      rawCred && IPREV_PATTERNS.credentialCode.test(rawCred)
        ? rawCred
        : `TP-CO-${plate}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const nowIso = new Date().toISOString();
    const existing = ws.bindings.get(plate);
    const binding: IpRevVehicleBinding = existing
      ? {
          ...existing,
          category,
          modality,
          alprReady,
          serviceStatus: 'ACTIVE',
          updatedAtIso: nowIso,
        }
      : {
          bindingId: makeId('BND'),
          ownerUid,
          plate,
          category,
          credentialCode,
          modality,
          serviceStatus: 'ACTIVE',
          alprReady,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        };

    ws.bindings.set(plate, binding);
    ws.listSequenceNumber += 1;
    return binding;
  }

  updateVehicleServiceStatus(
    ownerUid: string,
    rawPlate: unknown,
    nextStatus: 'ACTIVE' | 'SUSPENDED'
  ): IpRevVehicleBinding {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const plate = sanitizePlate(rawPlate);
    const binding = ws.bindings.get(plate);
    if (!binding) {
      throw new Error(`No existe vinculación vehicular para la placa ${plate}.`);
    }
    binding.serviceStatus = nextStatus;
    binding.updatedAtIso = new Date().toISOString();
    ws.listSequenceNumber += 1;
    return binding;
  }

  /**
   * 2. Gestión de TAG autorizados (ISO/IEC 18000-63: TID + EPC + CRC-16 + Listas de Control)
   * En modo sandbox, toda emisión se etiqueta estrictamente como SANDBOX_TEST_ONLY.
   */
  registerTag(
    ownerUid: string,
    body: {
      plate?: unknown;
      tidHex?: unknown;
      epcHex?: unknown;
      providerLabel?: unknown;
      initialListState?: unknown;
    }
  ): IpRevTagRecord {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const plate = sanitizePlate(body.plate);
    const binding = ws.bindings.get(plate);
    if (!binding) {
      throw new Error(`Registra y vincula primero el vehículo ${plate} antes de asociar un TAG.`);
    }

    const tidHex = sanitizeHexId(body.tidHex, IPREV_PATTERNS.tidHex, 'TID (ISO 18000-63)');
    const epcHex = sanitizeHexId(body.epcHex, IPREV_PATTERNS.epcHex, 'EPC (ISO 18000-63)');
    const crc16Hex = computeIso1800063Crc16(epcHex);
    const providerLabel =
      sanitizeText(body.providerLabel, 80) || 'Entorno Sandbox Independiente TroPass';

    const requestedState = body.initialListState
      ? sanitizeControlListState(body.initialListState)
      : 'POSITIVE_LIST';

    const gwStatus = this.gateway.getStatus();
    // Si hay un gateway externo real configurado, nunca se fuerza POSITIVE_LIST sin confirmación externa
    const listState: IpRevControlListState =
      gwStatus.mode === 'AUTHORIZED_EXTERNAL_GATEWAY' ? 'PENDING_AUTHORIZATION' : requestedState;

    const existingDup = Array.from(ws.tags.values()).find((t) => t.tidHex === tidHex);
    if (existingDup) {
      throw new Error(`El TID ${tidHex} ya está registrado en la placa ${existingDup.plate}.`);
    }

    const nowIso = new Date().toISOString();
    const record: IpRevTagRecord = {
      tagId: makeId('TAG'),
      ownerUid,
      bindingId: binding.bindingId,
      plate,
      tidHex,
      epcHex,
      crc16Hex,
      listState,
      authorizationSource:
        gwStatus.mode === 'AUTHORIZED_EXTERNAL_GATEWAY'
          ? 'AUTHORIZED_PROVIDER_CONFIRMED'
          : 'SANDBOX_TEST_ONLY',
      providerLabel,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    ws.tags.set(record.tagId, record);
    ws.listSequenceNumber += 1;
    return record;
  }

  updateTagListState(
    ownerUid: string,
    tagId: string,
    rawState: unknown
  ): IpRevTagRecord {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const tag = ws.tags.get(tagId);
    if (!tag || tag.ownerUid !== ownerUid) {
      throw new Error('TAG no encontrado en tu entorno.');
    }
    const nextState = sanitizeControlListState(rawState);
    if (
      this.gateway.getStatus().mode === 'AUTHORIZED_EXTERNAL_GATEWAY' &&
      nextState === 'POSITIVE_LIST'
    ) {
      throw new Error(
        'En modo producción, la inclusión en Lista Positiva requiere confirmación oficial del proveedor IP/REV.'
      );
    }
    tag.listState = nextState;
    tag.updatedAtIso = new Date().toISOString();
    ws.listSequenceNumber += 1;
    return tag;
  }

  getControlListSnapshot(ownerUid: string): IpRevControlListSnapshot {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const positiveList: IpRevControlListSnapshot['positiveList'] = [];
    const negativeList: IpRevControlListSnapshot['negativeList'] = [];

    for (const tag of ws.tags.values()) {
      const binding = ws.bindings.get(tag.plate);
      if (
        binding &&
        binding.serviceStatus === 'ACTIVE' &&
        tag.listState === 'POSITIVE_LIST'
      ) {
        positiveList.push({
          tagId: tag.tagId,
          tidHex: tag.tidHex,
          epcHex: tag.epcHex,
          plate: tag.plate,
          category: binding.category,
          modality: binding.modality,
        });
      } else {
        negativeList.push({
          tagId: tag.tagId,
          tidHex: tag.tidHex,
          plate: tag.plate,
          reason: binding?.serviceStatus === 'SUSPENDED' ? 'SUSPENDED' : tag.listState,
        });
      }
    }

    return {
      generatedAtIso: new Date().toISOString(),
      environment: this.gateway.getStatus().mode,
      listSequenceNumber: ws.listSequenceNumber,
      positiveList,
      negativeList,
    };
  }

  /**
   * 3. Consulta de saldos y elegibilidad de paso en tiempo real
   */
  queryBalance(
    ownerUid: string,
    req: IpRevBalanceQueryRequest
  ): IpRevBalanceQueryResponse {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const plate = sanitizePlate(req.plate);
    const binding = ws.bindings.get(plate);
    const reasonCodes: IpRevValidationCode[] = [];

    const matchingTag = Array.from(ws.tags.values()).find(
      (t) => t.plate === plate && (!req.tidHex || t.tidHex === req.tidHex.toUpperCase())
    );

    const station = req.stationCode
      ? SANDBOX_CORRIDOR_STATIONS.find((s) => s.stationCode === req.stationCode)
      : undefined;

    let estimatedTariffCop = 0;
    if (req.estimatedTariffCop !== undefined && req.estimatedTariffCop !== null) {
      estimatedTariffCop = sanitizeCopAmount(req.estimatedTariffCop, 'Tarifa estimada', 0, 5_000_000);
    } else if (station && binding) {
      estimatedTariffCop = station.officialTariffsCop[binding.category];
    }

    if (!binding) {
      reasonCodes.push('VEHICLE_NOT_BOUND');
    } else if (binding.serviceStatus !== 'ACTIVE') {
      reasonCodes.push('SERVICE_SUSPENDED');
    }

    if (matchingTag && matchingTag.listState !== 'POSITIVE_LIST') {
      reasonCodes.push('TAG_NOT_IN_POSITIVE_LIST');
    }

    const reservedHoldsCop = Array.from(ws.discrepancies.values())
      .filter((d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW')
      .reduce((sum, d) => sum + d.claimedAmountCop, 0);

    const sufficientForPassage =
      binding?.modality === 'POSPAGO' || ws.sandboxWalletBalanceCop >= estimatedTariffCop;
    if (!sufficientForPassage) {
      reasonCodes.push('INSUFFICIENT_BALANCE');
    }

    const eligibleForElectronicLane =
      Boolean(binding) &&
      binding!.serviceStatus === 'ACTIVE' &&
      sufficientForPassage &&
      (!matchingTag || matchingTag.listState === 'POSITIVE_LIST');

    if (reasonCodes.length === 0) {
      reasonCodes.push('OK');
    }

    return {
      environment: this.gateway.getStatus().mode,
      ownerUid,
      plate,
      vehicleBound: Boolean(binding),
      serviceStatus: binding ? binding.serviceStatus : 'NOT_FOUND',
      tagListState: matchingTag ? matchingTag.listState : 'NO_TAG',
      modality: binding ? binding.modality : null,
      availableBalanceCop: ws.sandboxWalletBalanceCop,
      reservedHoldsCop,
      estimatedTariffCop,
      sufficientForPassage,
      eligibleForElectronicLane,
      reasonCodes,
      queriedAtIso: new Date().toISOString(),
    };
  }

  /**
   * 4. Validación de cobros (Art. 27 Res. 20213040035125, categoría, duplicidad, TAG ISO 18000-63 y saldo)
   */
  validateCharge(
    ownerUid: string,
    rawReq: IpRevChargeValidationRequest
  ): IpRevChargeValidationResult {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const plate = sanitizePlate(rawReq.plate);
    const detectedCategory = sanitizeCategory(rawReq.detectedCategory);
    const chargedAmountCop = sanitizeCopAmount(rawReq.chargedAmountCop, 'Valor cobrado', 100, 10_000_000);
    const channel = sanitizeChannel(rawReq.channel);
    const stationCode = sanitizeText(rawReq.stationCode, 24).toUpperCase();
    const operatorPassageId = sanitizeText(rawReq.operatorPassageId, 64);

    const station = SANDBOX_CORRIDOR_STATIONS.find((s) => s.stationCode === stationCode);
    const binding = ws.bindings.get(plate);
    const reasonCodes: IpRevValidationCode[] = [];

    if (!binding) {
      reasonCodes.push('VEHICLE_NOT_BOUND');
    } else if (binding.serviceStatus !== 'ACTIVE') {
      reasonCodes.push('SERVICE_SUSPENDED');
    }

    // Validación de categoría contra vehículo vinculado
    if (binding && binding.category !== detectedCategory) {
      reasonCodes.push('CATEGORY_MISMATCH');
    }

    // Tarifa oficial aplicable (Anexo 1 + Artículo 27 protección al usuario)
    const effectiveCategory = binding ? binding.category : detectedCategory;
    const officialTariffCop = station
      ? station.officialTariffsCop[effectiveCategory]
      : chargedAmountCop;
    const varianceCop = chargedAmountCop - officialTariffCop;
    const art27Compliant = chargedAmountCop <= officialTariffCop;

    if (!art27Compliant) {
      reasonCodes.push('OVERCHARGE_ART27');
    }

    // Validación TAG ISO/IEC 18000-63 y Lista Positiva cuando el canal es RFID
    if (channel === 'RFID_ISO18000_63') {
      const tid = sanitizeText(rawReq.tidHex, 24).toUpperCase();
      const epc = sanitizeText(rawReq.epcHex, 24).toUpperCase();
      if (!IPREV_PATTERNS.tidHex.test(tid) || !IPREV_PATTERNS.epcHex.test(epc)) {
        reasonCodes.push('INVALID_ISO18000_63_FORMAT');
      } else {
        const tag = Array.from(ws.tags.values()).find(
          (t) => t.tidHex === tid && t.epcHex === epc && t.plate === plate
        );
        if (!tag || tag.listState !== 'POSITIVE_LIST') {
          reasonCodes.push('TAG_NOT_IN_POSITIVE_LIST');
        }
      }
    }

    // Detección de duplicidad por ID de paso o ventana anti-passback (2 min misma placa/estación)
    const passageMs = rawReq.passageTimestampIso
      ? Date.parse(rawReq.passageTimestampIso)
      : Date.now();
    const safePassageMs = Number.isNaN(passageMs) ? Date.now() : passageMs;

    const duplicateDetected = ws.transactions.some((tx) => {
      if (tx.status === 'REJECTED') return false;
      if (operatorPassageId && tx.operatorPassageId === operatorPassageId) return true;
      if (tx.plate === plate && tx.stationCode === stationCode) {
        const txMs = Date.parse(tx.passageTimestampIso);
        return Math.abs(safePassageMs - txMs) <= ANTI_PASSBACK_WINDOW_MS;
      }
      return false;
    });

    if (duplicateDetected) {
      reasonCodes.push('DUPLICATE_PASSAGE');
    }

    if (binding?.modality !== 'POSPAGO' && ws.sandboxWalletBalanceCop < chargedAmountCop) {
      reasonCodes.push('INSUFFICIENT_BALANCE');
    }

    const valid = reasonCodes.length === 0;
    if (valid) {
      reasonCodes.push('OK');
    }

    return {
      valid,
      environment: this.gateway.getStatus().mode,
      reasonCodes,
      officialTariffCop,
      chargedAmountCop,
      varianceCop,
      art27Compliant,
      duplicateDetected,
      checkedAtIso: new Date().toISOString(),
    };
  }

  /**
   * 5. Recepción de transacciones de paso desde Operador de Peaje (OP -> INT)
   */
  ingestPassageTransaction(
    ownerUid: string,
    body: {
      operatorCode?: unknown;
      stationCode?: unknown;
      laneId?: unknown;
      operatorPassageId?: unknown;
      plate?: unknown;
      tidHex?: unknown;
      epcHex?: unknown;
      detectedCategory?: unknown;
      chargedAmountCop?: unknown;
      passageTimestampIso?: unknown;
      channel?: unknown;
    }
  ): {
    transaction: IpRevPassageTransaction;
    validation: IpRevChargeValidationResult;
    idempotentReplay: boolean;
  } {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const operatorPassageId = sanitizeText(body.operatorPassageId, 64) || makeId('OPPAS');
    if (!IPREV_PATTERNS.passageId.test(operatorPassageId)) {
      throw new Error('operatorPassageId contiene caracteres no permitidos.');
    }

    // Idempotencia estricta: si el mismo operatorPassageId ya fue recibido, retorna el mismo registro sin doble débito
    const existingByOpId = ws.transactions.find((t) => t.operatorPassageId === operatorPassageId);
    if (existingByOpId) {
      return {
        transaction: existingByOpId,
        validation: {
          valid: existingByOpId.status === 'APPROVED',
          environment: this.gateway.getStatus().mode,
          reasonCodes: existingByOpId.validationCodes,
          officialTariffCop: existingByOpId.officialTariffCop,
          chargedAmountCop: existingByOpId.chargedAmountCop,
          varianceCop: existingByOpId.chargedAmountCop - existingByOpId.officialTariffCop,
          art27Compliant: existingByOpId.chargedAmountCop <= existingByOpId.officialTariffCop,
          duplicateDetected: true,
          checkedAtIso: new Date().toISOString(),
        },
        idempotentReplay: true,
      };
    }

    const plate = sanitizePlate(body.plate);
    const detectedCategory = sanitizeCategory(body.detectedCategory);
    const chargedAmountCop = sanitizeCopAmount(body.chargedAmountCop, 'Valor cobrado', 100, 10_000_000);
    const channel: IpRevIdentificationChannel = sanitizeChannel(body.channel);
    const stationCode = sanitizeText(body.stationCode, 24).toUpperCase() || SANDBOX_CORRIDOR_STATIONS[0].stationCode;
    const station = SANDBOX_CORRIDOR_STATIONS.find((s) => s.stationCode === stationCode);
    const operatorCode = sanitizeText(body.operatorCode, 24).toUpperCase() || station?.operatorCode || 'OP-SBX-GEN';
    const laneId = sanitizeText(body.laneId, 24) || 'CARRIL-REV-01';
    const passageTimestampIso =
      typeof body.passageTimestampIso === 'string' && !Number.isNaN(Date.parse(body.passageTimestampIso))
        ? new Date(body.passageTimestampIso).toISOString()
        : new Date().toISOString();

    const validation = this.validateCharge(ownerUid, {
      operatorCode,
      stationCode,
      operatorPassageId,
      plate,
      tidHex: typeof body.tidHex === 'string' ? body.tidHex : '',
      epcHex: typeof body.epcHex === 'string' ? body.epcHex : '',
      detectedCategory,
      chargedAmountCop,
      passageTimestampIso,
      channel,
    });

    const binding = ws.bindings.get(plate);
    let debitedAmountCop = 0;
    let status: IpRevPassageTransaction['status'] = 'REJECTED';

    if (validation.valid) {
      debitedAmountCop = chargedAmountCop;
      if (binding?.modality !== 'POSPAGO') {
        ws.sandboxWalletBalanceCop = Math.max(0, ws.sandboxWalletBalanceCop - debitedAmountCop);
      }
      status = 'APPROVED';
    }

    const transaction: IpRevPassageTransaction = {
      transactionId: makeId('IPTX'),
      operatorPassageId,
      ownerUid,
      operatorCode,
      operatorName: station?.operatorName || 'Operador Vial (Sandbox)',
      stationCode,
      stationName: station?.stationName || `Estación ${stationCode}`,
      laneId,
      plate,
      tidHex: sanitizeText(body.tidHex, 24).toUpperCase(),
      epcHex: sanitizeText(body.epcHex, 24).toUpperCase(),
      channel,
      boundCategory: binding?.category || null,
      detectedCategory,
      officialTariffCop: validation.officialTariffCop,
      chargedAmountCop,
      debitedAmountCop,
      balanceAfterCop: ws.sandboxWalletBalanceCop,
      status,
      validationCodes: validation.reasonCodes,
      passageTimestampIso,
      receivedAtIso: new Date().toISOString(),
      reconciliationId: null,
    };

    ws.transactions.unshift(transaction);
    return { transaction, validation, idempotentReplay: false };
  }

  /**
   * 6. Conciliación financiera periódica (Anexo 2 Financiero — cruce OP vs INT)
   */
  runFinancialReconciliation(
    ownerUid: string,
    req: IpRevReconciliationRunRequest
  ): IpRevReconciliationReport {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const operatorCode = sanitizeText(req.operatorCode, 24).toUpperCase();
    if (!IPREV_PATTERNS.operatorCode.test(operatorCode)) {
      throw new Error('Código de operador inválido para conciliación.');
    }

    const cutoffDate = sanitizeText(req.cutoffDate, 10) || new Date().toISOString().slice(0, 10);
    if (!IPREV_PATTERNS.cutoffDate.test(cutoffDate)) {
      throw new Error('Fecha de corte inválida. Usa formato YYYY-MM-DD.');
    }

    if (!Array.isArray(req.operatorRows) || req.operatorRows.length > 500) {
      throw new Error('El lote del operador debe contener entre 0 y 500 registros.');
    }

    const sanitizedOpRows: IpRevOperatorSettlementRow[] = req.operatorRows.map((r) => ({
      operatorPassageId: sanitizeText(r.operatorPassageId, 64),
      stationCode: sanitizeText(r.stationCode, 24).toUpperCase(),
      plate: sanitizePlate(r.plate),
      chargedAmountCop: sanitizeCopAmount(r.chargedAmountCop, 'Valor reportado por operador', 0, 10_000_000),
      passageTimestampIso:
        typeof r.passageTimestampIso === 'string' && !Number.isNaN(Date.parse(r.passageTimestampIso))
          ? new Date(r.passageTimestampIso).toISOString()
          : new Date().toISOString(),
    }));

    const intermediaryTxs = ws.transactions.filter(
      (tx) => tx.operatorCode === operatorCode && tx.status !== 'REJECTED'
    );

    const txByOpId = new Map<string, IpRevPassageTransaction>();
    intermediaryTxs.forEach((tx) => txByOpId.set(tx.operatorPassageId, tx));

    const seenOpIds = new Set<string>();
    const items: IpRevReconciliationItem[] = [];
    const reconciliationId = makeId('CONC');

    for (const opRow of sanitizedOpRows) {
      if (seenOpIds.has(opRow.operatorPassageId)) {
        items.push({
          operatorPassageId: opRow.operatorPassageId,
          stationCode: opRow.stationCode,
          plate: opRow.plate,
          operatorAmountCop: opRow.chargedAmountCop,
          intermediaryAmountCop: 0,
          varianceCop: opRow.chargedAmountCop,
          matchStatus: 'DUPLICATE_IN_OPERATOR',
          suggestedAction: 'Rechazar registro duplicado del archivo del operador y abrir ajuste.',
        });
        continue;
      }
      seenOpIds.add(opRow.operatorPassageId);

      const intTx = txByOpId.get(opRow.operatorPassageId);
      if (!intTx) {
        items.push({
          operatorPassageId: opRow.operatorPassageId,
          stationCode: opRow.stationCode,
          plate: opRow.plate,
          operatorAmountCop: opRow.chargedAmountCop,
          intermediaryAmountCop: 0,
          varianceCop: opRow.chargedAmountCop,
          matchStatus: 'MISSING_IN_INTERMEDIARY',
          suggestedAction: 'Solicitar evidencia de antena/foto de carril al operador antes de compensar.',
        });
        continue;
      }

      intTx.reconciliationId = reconciliationId;
      const variance = opRow.chargedAmountCop - intTx.debitedAmountCop;
      if (variance === 0) {
        items.push({
          operatorPassageId: opRow.operatorPassageId,
          stationCode: opRow.stationCode,
          plate: opRow.plate,
          operatorAmountCop: opRow.chargedAmountCop,
          intermediaryAmountCop: intTx.debitedAmountCop,
          varianceCop: 0,
          matchStatus: 'MATCHED',
          suggestedAction: 'Incluir en dispersión financiera al operador.',
        });
      } else {
        items.push({
          operatorPassageId: opRow.operatorPassageId,
          stationCode: opRow.stationCode,
          plate: opRow.plate,
          operatorAmountCop: opRow.chargedAmountCop,
          intermediaryAmountCop: intTx.debitedAmountCop,
          varianceCop: variance,
          matchStatus: 'AMOUNT_VARIANCE',
          suggestedAction:
            'Diferencia de valor contra tarifa Art. 27 o categoría. Escalar a mesa de conciliación OBIP.',
        });
      }
    }

    // Detectar transacciones existentes en TroPass no reportadas por el operador
    for (const intTx of intermediaryTxs) {
      if (!seenOpIds.has(intTx.operatorPassageId)) {
        items.push({
          operatorPassageId: intTx.operatorPassageId,
          stationCode: intTx.stationCode,
          plate: intTx.plate,
          operatorAmountCop: 0,
          intermediaryAmountCop: intTx.debitedAmountCop,
          varianceCop: -intTx.debitedAmountCop,
          matchStatus: 'MISSING_IN_OPERATOR',
          suggestedAction: 'Retener liquidación o iniciar devolución preventiva al usuario si el operador no reclama.',
        });
      }
    }

    const matchedCount = items.filter((i) => i.matchStatus === 'MATCHED').length;
    const discrepancyCount = items.length - matchedCount;
    const totalOperatorAmountCop = sanitizedOpRows.reduce((s, r) => s + r.chargedAmountCop, 0);
    const totalIntermediaryAmountCop = intermediaryTxs.reduce((s, t) => s + t.debitedAmountCop, 0);
    const netSettlementPayableCop = items
      .filter((i) => i.matchStatus === 'MATCHED')
      .reduce((s, i) => s + i.intermediaryAmountCop, 0);

    const report: IpRevReconciliationReport = {
      reconciliationId,
      environment: this.gateway.getStatus().mode,
      ownerUid,
      operatorCode,
      cutoffDate,
      executedAtIso: new Date().toISOString(),
      totalOperatorCount: sanitizedOpRows.length,
      totalIntermediaryCount: intermediaryTxs.length,
      matchedCount,
      discrepancyCount,
      totalOperatorAmountCop,
      totalIntermediaryAmountCop,
      netVarianceCop: totalOperatorAmountCop - totalIntermediaryAmountCop,
      netSettlementPayableCop,
      status: discrepancyCount === 0 ? 'CONCILIATED' : 'CONCILIATED_WITH_DISCREPANCIES',
      items,
    };

    ws.reconciliations.unshift(report);
    return report;
  }

  /**
   * 7. Devoluciones y resolución de discrepancias (Anexo 4 OBIP / PQRS)
   */
  openDiscrepancy(
    ownerUid: string,
    body: {
      transactionId?: unknown;
      type?: unknown;
      claimedAmountCop?: unknown;
      description?: unknown;
    }
  ): IpRevDiscrepancyCase {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const transactionId = sanitizeText(body.transactionId, 64);
    const tx = ws.transactions.find((t) => t.transactionId === transactionId && t.ownerUid === ownerUid);
    if (!tx) {
      throw new Error('Transacción no encontrada para abrir discrepancia.');
    }
    if (tx.status === 'REFUNDED') {
      throw new Error('Esta transacción ya cuenta con devolución acreditada.');
    }
    if (tx.debitedAmountCop <= 0) {
      throw new Error('Solo se pueden abrir devoluciones sobre transacciones con débito efectivamente aplicado.');
    }

    const type: IpRevDiscrepancyType = sanitizeDiscrepancyType(body.type);
    const maxClaimable = tx.debitedAmountCop;
    const claimedAmountCop =
      body.claimedAmountCop !== undefined && body.claimedAmountCop !== ''
        ? sanitizeCopAmount(body.claimedAmountCop, 'Monto reclamado', 100, maxClaimable)
        : maxClaimable;
    const description =
      sanitizeText(body.description, 280) ||
      `Reclamación OBIP (${type}) sobre paso ${tx.operatorPassageId}.`;

    const discrepancy: IpRevDiscrepancyCase = {
      discrepancyId: makeId('DISC'),
      ownerUid,
      transactionId: tx.transactionId,
      operatorPassageId: tx.operatorPassageId,
      plate: tx.plate,
      stationName: tx.stationName,
      type,
      claimedAmountCop,
      approvedRefundCop: 0,
      status: 'OPEN',
      description,
      resolutionNotes: '',
      refundId: null,
      openedAtIso: new Date().toISOString(),
      resolvedAtIso: null,
    };

    tx.status = 'DISPUTED';
    ws.discrepancies.set(discrepancy.discrepancyId, discrepancy);
    return discrepancy;
  }

  resolveDiscrepancy(
    ownerUid: string,
    discrepancyId: string,
    body: {
      decision?: unknown;
      approvedRefundCop?: unknown;
      resolutionNotes?: unknown;
    }
  ): { discrepancy: IpRevDiscrepancyCase; refund: IpRevRefundRecord | null; newBalanceCop: number } {
    const ws = this.getOrCreateWorkspace(ownerUid);
    const disc = ws.discrepancies.get(discrepancyId);
    if (!disc || disc.ownerUid !== ownerUid) {
      throw new Error('Caso de discrepancia no encontrado.');
    }
    if (disc.status === 'RESOLVED_REFUNDED' || disc.status === 'RESOLVED_REJECTED') {
      throw new Error('Este caso de discrepancia ya fue resuelto.');
    }

    const decision = sanitizeText(body.decision, 32).toUpperCase();
    if (decision !== 'APPROVE_REFUND' && decision !== 'REJECT') {
      throw new Error('Decisión inválida. Usa APPROVE_REFUND o REJECT.');
    }

    const resolutionNotes =
      sanitizeText(body.resolutionNotes, 280) ||
      (decision === 'APPROVE_REFUND'
        ? 'Validado en mesa de conciliación OBIP. Devolución acreditada al titular.'
        : 'Reclamación desestimada con soporte de paso válido del operador.');

    const tx = ws.transactions.find((t) => t.transactionId === disc.transactionId);
    const nowIso = new Date().toISOString();
    let refund: IpRevRefundRecord | null = null;

    if (decision === 'APPROVE_REFUND') {
      const refundAmount =
        body.approvedRefundCop !== undefined && body.approvedRefundCop !== ''
          ? sanitizeCopAmount(body.approvedRefundCop, 'Monto de devolución', 100, disc.claimedAmountCop)
          : disc.claimedAmountCop;

      ws.sandboxWalletBalanceCop = Math.min(100_000_000, ws.sandboxWalletBalanceCop + refundAmount);

      refund = {
        refundId: makeId('DEV'),
        discrepancyId: disc.discrepancyId,
        transactionId: disc.transactionId,
        ownerUid,
        amountCop: refundAmount,
        balanceAfterCop: ws.sandboxWalletBalanceCop,
        reason: resolutionNotes,
        creditedAtIso: nowIso,
      };

      disc.approvedRefundCop = refundAmount;
      disc.status = 'RESOLVED_REFUNDED';
      disc.refundId = refund.refundId;
      disc.resolutionNotes = resolutionNotes;
      disc.resolvedAtIso = nowIso;

      if (tx) tx.status = 'REFUNDED';
      ws.refunds.unshift(refund);
    } else {
      disc.status = 'RESOLVED_REJECTED';
      disc.resolutionNotes = resolutionNotes;
      disc.resolvedAtIso = nowIso;
      if (tx && tx.debitedAmountCop > 0) tx.status = 'APPROVED';
    }

    return {
      discrepancy: disc,
      refund,
      newBalanceCop: ws.sandboxWalletBalanceCop,
    };
  }
}

export const ipRevEngine = new IpRevInteroperabilityEngine();
