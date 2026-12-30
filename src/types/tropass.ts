import type { Timestamp } from 'firebase/firestore';

export type DocumentType = 'CC' | 'CE' | 'NIT' | 'PAS';
export type PaymentMethod = 'PSE' | 'NEQUI' | 'DAVIPLATA' | 'CARD' | 'BREB';
export type TransactionPaymentMethod = 'WALLET_RFID' | 'WALLET_QR' | 'PSE' | 'NEQUI' | 'DAVIPLATA' | 'CARD' | 'BREB';
export type VehicleServiceType = 'PARTICULAR' | 'PUBLICO';
export type VehicleCategory = 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII';
export type RfidStatus = 'UNLINKED' | 'REQUESTED' | 'PENDING_CONFIRMATION' | 'ACTIVE' | 'BLOCKED';
export type VehicleStatus = 'ACTIVE' | 'PAUSED';
export type CredentialStatus = 'ACTIVE' | 'SUSPENDED';
export type TagProviderStatus =
  | 'NOT_REQUESTED'
  | 'REQUESTED'
  | 'PENDING_PROVIDER_CONFIRMATION'
  | 'CONFIRMED_BY_PROVIDER'
  | 'SUSPENDED';
export type IdentificationMode = 'QR_ONLY' | 'MULTI_CHANNEL_READY';
export type AlprProviderStatus =
  | 'NOT_ENABLED'
  | 'READY_FOR_AUTHORIZED_LPR'
  | 'AUTHORIZED_ACTIVE';
export type TransactionType = 'TOLL' | 'RECHARGE' | 'AUTO_RECHARGE' | 'MOBILITY';
export type TransactionDirection = 'DEBIT' | 'CREDIT';
export type TransactionStatus = 'COMPLETED' | 'PENDING' | 'FAILED';
export type NotificationCategory = 'TOLL' | 'WALLET' | 'RFID' | 'VEHICLE' | 'SYSTEM';

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  documentType: DocumentType;
  documentNumber: string;
  phone: string;
  city: string;
  walletBalance: number;
  autoPayEnabled: boolean;
  autoRechargeEnabled: boolean;
  autoRechargeThreshold: number;
  autoRechargeAmount: number;
  preferredPaymentMethod: PaymentMethod;
  notifyTollPayments: boolean;
  notifyLowBalance: boolean;
  notifyPromotions: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Vehicle {
  id: string;
  userId: string;
  plate: string;
  brand: string;
  model: string;
  year: number;
  color: string;
  serviceType: VehicleServiceType;
  category: VehicleCategory;
  credentialCode: string;
  rfidTagCode: string;
  rfidStatus: RfidStatus;
  autoPayEnabled: boolean;
  status: VehicleStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

/**
 * Límites de gasto configurables por vehículo almacenados en /users/{uid}/vehicleLimits/{vehicleId}
 */
export interface VehicleSpendingLimit {
  vehicleId: string;
  userId: string;
  plate: string;
  dailyLimitCop: number;
  monthlyLimitCop: number;
  perPassageMaxCop: number;
  alertAtPercent: number;
  blockWhenExceeded: boolean;
  enabled: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

/**
 * Credencial virtual permanente almacenada en /users/{uid}/credentials/{id}
 */
export interface VirtualCredential {
  id: string;
  credentialCode: string;
  ownerId: string;
  vehicleId: string;
  plate: string;
  category: VehicleCategory;
  status: CredentialStatus;
  suspensionReason: string;
  balanceSnapshot: number;
  tagReference: string;
  tagProviderStatus: TagProviderStatus;
  tagProviderName: string;
  tagRequestId: string;
  identificationMode: IdentificationMode;
  alprOptIn: boolean;
  alprProviderStatus: AlprProviderStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Transaction {
  id: string;
  userId: string;
  type: TransactionType;
  direction: TransactionDirection;
  amount: number;
  balanceAfter: number;
  title: string;
  subtitle: string;
  referenceCode: string;
  paymentMethod: TransactionPaymentMethod;
  vehicleId: string;
  vehiclePlate: string;
  tollName: string;
  tollPlaceId: string;
  tollCategory: string;
  status: TransactionStatus;
  createdAt?: Timestamp;
}

export interface NotificationItem {
  id: string;
  userId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  read: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TollStation {
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  corridor: string;
  baseTariffCat1: number;
  electronicLane: boolean;
}

/**
 * Synchronized verbatim with firebase-blueprint.json & firestore.rules
 */
export const VALIDATION_RULES = {
  idPattern: /^[a-zA-Z0-9_-]{1,128}$/,
  platePattern: /^[A-Z]{3}[0-9]{2}[0-9A-Z]$/,
  credentialPattern: /^TP-CO-[A-Z0-9]{4,18}$/,
  rfidTagPattern: /^[A-Z0-9-]{6,32}$/,
  documentNumberPattern: /^[a-zA-Z0-9-]{0,25}$/,
  phonePattern: /^[0-9+\s-]{0,20}$/,
  maxFullName: 100,
  maxBrand: 50,
  maxModel: 60,
  maxColor: 30,
  maxCity: 60,
  maxSuspensionReason: 160,
  maxProviderName: 80,
  minYear: 1970,
  maxYear: 2030,
  maxWalletBalance: 100000000,
  minAutoRechargeAmount: 10000,
  maxAutoRechargeAmount: 5000000,
} as const;

export interface VehicleCategoryMeta {
  code: VehicleCategory;
  label: string;
  shortLabel: string;
  description: string;
  tariffMultiplier: number;
  referenceTariffCop: number;
}

/**
 * Clasificación vehicular estándar de peajes en Colombia (INVIAS / ANI)
 */
export const VEHICLE_CATEGORIES: Record<VehicleCategory, VehicleCategoryMeta> = {
  I: {
    code: 'I',
    label: 'Categoría I',
    shortLabel: 'Cat. I · Automóvil',
    description: 'Automóviles, camperos, camionetas y microbuses con ejes de llanta sencilla',
    tariffMultiplier: 1.0,
    referenceTariffCop: 15400,
  },
  II: {
    code: 'II',
    label: 'Categoría II',
    shortLabel: 'Cat. II · Bus / 2 Ejes',
    description: 'Buses, busetas, microbuses con eje trasero doble y camiones de dos ejes',
    tariffMultiplier: 1.45,
    referenceTariffCop: 22300,
  },
  III: {
    code: 'III',
    label: 'Categoría III',
    shortLabel: 'Cat. III · 3-4 Ejes',
    description: 'Vehículos de pasajeros y de carga de tres y cuatro ejes',
    tariffMultiplier: 2.35,
    referenceTariffCop: 36200,
  },
  IV: {
    code: 'IV',
    label: 'Categoría IV',
    shortLabel: 'Cat. IV · 5 Ejes',
    description: 'Vehículos de carga de cinco ejes',
    tariffMultiplier: 3.15,
    referenceTariffCop: 48500,
  },
  V: {
    code: 'V',
    label: 'Categoría V',
    shortLabel: 'Cat. V · 6+ Ejes',
    description: 'Vehículos de carga de seis o más ejes',
    tariffMultiplier: 3.9,
    referenceTariffCop: 60100,
  },
  VI: {
    code: 'VI',
    label: 'Categoría VI',
    shortLabel: 'Cat. VI · Especial',
    description: 'Maquinaria pesada, transporte especial y convoy autorizado',
    tariffMultiplier: 4.5,
    referenceTariffCop: 69300,
  },
  VII: {
    code: 'VII',
    label: 'Categoría VII',
    shortLabel: 'Cat. VII · Motocicleta',
    description: 'Motocicletas y vehículos ligeros habilitados para movilidad electrónica',
    tariffMultiplier: 0.45,
    referenceTariffCop: 6900,
  },
};

export const PAYMENT_METHOD_LABELS: Record<TransactionPaymentMethod, string> = {
  WALLET_RFID: 'Débito RFID TroPass',
  WALLET_QR: 'Credencial Virtual QR',
  PSE: 'PSE (Débito Bancario · OnePay)',
  NEQUI: 'Nequi · OnePay',
  DAVIPLATA: 'Daviplata · OnePay',
  CARD: 'Tarjeta (OnePay Elements)',
  BREB: 'Bre-B (Pago Inmediato · OnePay)',
};

export function formatCOP(value: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(value);
}

export function calculateTariffForCategory(baseCat1: number, category: VehicleCategory): number {
  const meta = VEHICLE_CATEGORIES[category];
  const raw = baseCat1 * meta.tariffMultiplier;
  return Math.round(raw / 100) * 100;
}

export function formatDateCO(ts?: Timestamp): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Recién registrado';
  return new Intl.DateTimeFormat('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(ts.toDate());
}
