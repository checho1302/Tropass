/**
 * Contratos compartidos del Motor de Interoperabilidad IP/REV de TroPass
 * Basado en la Resolución 20213040035125 de 2021 del Ministerio de Transporte
 * de Colombia y su modificación Resolución 20213040051695 de 2021 (Sistema IP/REV - Colpass).
 */

export type IpRevEnvironmentMode = 'INDEPENDENT_SANDBOX' | 'AUTHORIZED_EXTERNAL_GATEWAY';

export type IpRevVehicleCategory = 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII';

export type IpRevAccountModality = 'PREPAGO' | 'POSPAGO';

export type IpRevControlListState =
  | 'PENDING_AUTHORIZATION'
  | 'POSITIVE_LIST'
  | 'NEGATIVE_LIST'
  | 'SUSPENDED';

export type IpRevTagAuthorizationSource =
  | 'SANDBOX_TEST_ONLY'
  | 'AUTHORIZED_PROVIDER_CONFIRMED';

export type IpRevIdentificationChannel =
  | 'RFID_ISO18000_63'
  | 'VIRTUAL_QR_BACKUP'
  | 'OPTICAL_ALPR_READY';

export type IpRevValidationCode =
  | 'OK'
  | 'OVERCHARGE_ART27'
  | 'CATEGORY_MISMATCH'
  | 'DUPLICATE_PASSAGE'
  | 'TAG_NOT_IN_POSITIVE_LIST'
  | 'INVALID_ISO18000_63_FORMAT'
  | 'VEHICLE_NOT_BOUND'
  | 'SERVICE_SUSPENDED'
  | 'INSUFFICIENT_BALANCE';

export type IpRevPassageStatus = 'APPROVED' | 'REJECTED' | 'DISPUTED' | 'REFUNDED';

export type IpRevDiscrepancyType =
  | 'DUPLICATE_CHARGE'
  | 'OVERCHARGE_ART27'
  | 'CATEGORY_MISMATCH'
  | 'ANTENNA_MISREAD'
  | 'UNRECOGNIZED_PASSAGE';

export type IpRevDiscrepancyStatus =
  | 'OPEN'
  | 'UNDER_REVIEW'
  | 'RESOLVED_REFUNDED'
  | 'RESOLVED_REJECTED';

export type IpRevReconciliationMatchStatus =
  | 'MATCHED'
  | 'AMOUNT_VARIANCE'
  | 'MISSING_IN_INTERMEDIARY'
  | 'MISSING_IN_OPERATOR'
  | 'DUPLICATE_IN_OPERATOR';

export interface IpRevNormativeReference {
  resolution: string;
  title: string;
  scope: string;
  annexesCovered: string[];
}

export const IPREV_NORMATIVE_REFERENCES: IpRevNormativeReference[] = [
  {
    resolution: 'Resolución 20213040035125 de 2021',
    title: 'Reglamentación del Sistema IP/REV (Colpass) — Ministerio de Transporte',
    scope:
      'Define roles de Operador de Peaje (OP) e Intermediador (INT), lectura RFID ISO/IEC 18000-63 (TID/EPC + CRC-16), listas de control, techo tarifario del Art. 27, conciliación financiera y acuerdos OBIP.',
    annexesCovered: [
      'Anexo 1 Técnico (ISO/IEC 18000-63, Listas, Transacciones de Paso)',
      'Anexo 2 Financiero (Saldos, Compensación y Conciliación)',
      'Anexo 3 Colpass (Identificación interoperable)',
      'Anexo 4 OBIP (Oferta Básica de Interoperabilidad y PQRS/Devoluciones)',
    ],
  },
  {
    resolution: 'Resolución 20213040051695 de 2021',
    title: 'Modificación de la Resolución 20213040035125 de 2021',
    scope:
      'Ajusta protocolos técnicos de interconexión (numeral 1.6.9 del Anexo 1 Técnico), plazos de habilitación y reestructura el Anexo 6 sobre el Comité Técnico de Operación.',
    annexesCovered: [
      'Modificación Art. 8, 33 y 34',
      'Ajuste Anexo 1 Técnico numeral 1.6.9',
      'Sustitución Anexo 6 (Comité Técnico de Operación)',
    ],
  },
];

export interface IpRevSandboxStationTariff {
  stationCode: string;
  stationName: string;
  operatorCode: string;
  operatorName: string;
  corridor: string;
  officialTariffsCop: Record<IpRevVehicleCategory, number>;
}

export interface IpRevVehicleBinding {
  bindingId: string;
  ownerUid: string;
  plate: string;
  category: IpRevVehicleCategory;
  credentialCode: string;
  modality: IpRevAccountModality;
  serviceStatus: 'ACTIVE' | 'SUSPENDED';
  alprReady: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface IpRevTagRecord {
  tagId: string;
  ownerUid: string;
  bindingId: string;
  plate: string;
  tidHex: string; // Tag Identifier único ISO/IEC 18000-63 (16-24 hex)
  epcHex: string; // Electronic Product Code ISO/IEC 18000-63 (24 hex)
  crc16Hex: string; // Verificación de integridad CRC-16 CCITT sobre EPC
  listState: IpRevControlListState;
  authorizationSource: IpRevTagAuthorizationSource;
  providerLabel: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface IpRevControlListSnapshot {
  generatedAtIso: string;
  environment: IpRevEnvironmentMode;
  listSequenceNumber: number;
  positiveList: Array<{
    tagId: string;
    tidHex: string;
    epcHex: string;
    plate: string;
    category: IpRevVehicleCategory;
    modality: IpRevAccountModality;
  }>;
  negativeList: Array<{
    tagId: string;
    tidHex: string;
    plate: string;
    reason: IpRevControlListState;
  }>;
}

export interface IpRevBalanceQueryRequest {
  plate: string;
  tidHex?: string;
  stationCode?: string;
  estimatedTariffCop?: number;
}

export interface IpRevBalanceQueryResponse {
  environment: IpRevEnvironmentMode;
  ownerUid: string;
  plate: string;
  vehicleBound: boolean;
  serviceStatus: 'ACTIVE' | 'SUSPENDED' | 'NOT_FOUND';
  tagListState: IpRevControlListState | 'NO_TAG';
  modality: IpRevAccountModality | null;
  availableBalanceCop: number;
  reservedHoldsCop: number;
  estimatedTariffCop: number;
  sufficientForPassage: boolean;
  eligibleForElectronicLane: boolean;
  reasonCodes: IpRevValidationCode[];
  queriedAtIso: string;
}

export interface IpRevChargeValidationRequest {
  operatorCode: string;
  stationCode: string;
  operatorPassageId: string;
  plate: string;
  tidHex?: string;
  epcHex?: string;
  detectedCategory: IpRevVehicleCategory;
  chargedAmountCop: number;
  passageTimestampIso?: string;
  channel?: IpRevIdentificationChannel;
}

export interface IpRevChargeValidationResult {
  valid: boolean;
  environment: IpRevEnvironmentMode;
  reasonCodes: IpRevValidationCode[];
  officialTariffCop: number;
  chargedAmountCop: number;
  varianceCop: number;
  art27Compliant: boolean;
  duplicateDetected: boolean;
  checkedAtIso: string;
}

export interface IpRevPassageTransaction {
  transactionId: string;
  operatorPassageId: string;
  ownerUid: string;
  operatorCode: string;
  operatorName: string;
  stationCode: string;
  stationName: string;
  laneId: string;
  plate: string;
  tidHex: string;
  epcHex: string;
  channel: IpRevIdentificationChannel;
  boundCategory: IpRevVehicleCategory | null;
  detectedCategory: IpRevVehicleCategory;
  officialTariffCop: number;
  chargedAmountCop: number;
  debitedAmountCop: number;
  balanceAfterCop: number;
  status: IpRevPassageStatus;
  validationCodes: IpRevValidationCode[];
  passageTimestampIso: string;
  receivedAtIso: string;
  reconciliationId: string | null;
}

export interface IpRevOperatorSettlementRow {
  operatorPassageId: string;
  stationCode: string;
  plate: string;
  chargedAmountCop: number;
  passageTimestampIso: string;
}

export interface IpRevReconciliationRunRequest {
  operatorCode: string;
  cutoffDate: string; // YYYY-MM-DD
  operatorRows: IpRevOperatorSettlementRow[];
}

export interface IpRevReconciliationItem {
  operatorPassageId: string;
  stationCode: string;
  plate: string;
  operatorAmountCop: number;
  intermediaryAmountCop: number;
  varianceCop: number;
  matchStatus: IpRevReconciliationMatchStatus;
  suggestedAction: string;
}

export interface IpRevReconciliationReport {
  reconciliationId: string;
  environment: IpRevEnvironmentMode;
  ownerUid: string;
  operatorCode: string;
  cutoffDate: string;
  executedAtIso: string;
  totalOperatorCount: number;
  totalIntermediaryCount: number;
  matchedCount: number;
  discrepancyCount: number;
  totalOperatorAmountCop: number;
  totalIntermediaryAmountCop: number;
  netVarianceCop: number;
  netSettlementPayableCop: number;
  status: 'CONCILIATED' | 'CONCILIATED_WITH_DISCREPANCIES';
  items: IpRevReconciliationItem[];
}

export interface IpRevRefundRecord {
  refundId: string;
  discrepancyId: string;
  transactionId: string;
  ownerUid: string;
  amountCop: number;
  balanceAfterCop: number;
  reason: string;
  creditedAtIso: string;
}

export interface IpRevDiscrepancyCase {
  discrepancyId: string;
  ownerUid: string;
  transactionId: string;
  operatorPassageId: string;
  plate: string;
  stationName: string;
  type: IpRevDiscrepancyType;
  claimedAmountCop: number;
  approvedRefundCop: number;
  status: IpRevDiscrepancyStatus;
  description: string;
  resolutionNotes: string;
  refundId: string | null;
  openedAtIso: string;
  resolvedAtIso: string | null;
}

export interface IpRevSandboxStateSnapshot {
  environment: IpRevEnvironmentMode;
  externalGatewayConfigured: boolean;
  ownerUid: string;
  sandboxWalletBalanceCop: number;
  normativeReferences: IpRevNormativeReference[];
  stations: IpRevSandboxStationTariff[];
  bindings: IpRevVehicleBinding[];
  tags: IpRevTagRecord[];
  transactions: IpRevPassageTransaction[];
  reconciliations: IpRevReconciliationReport[];
  discrepancies: IpRevDiscrepancyCase[];
  refunds: IpRevRefundRecord[];
}
