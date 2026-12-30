import type {
  IpRevAccountModality,
  IpRevControlListState,
  IpRevDiscrepancyType,
  IpRevIdentificationChannel,
  IpRevVehicleCategory,
} from '../../shared/iprevTypes';

export const IPREV_PATTERNS = {
  plate: /^[A-Z]{3}[0-9]{2}[0-9A-Z]$/,
  credentialCode: /^TP-CO-[A-Z0-9]{4,18}$/,
  tidHex: /^[0-9A-F]{16,24}$/,
  epcHex: /^[0-9A-F]{24}$/,
  operatorCode: /^[A-Z0-9_-]{3,24}$/,
  stationCode: /^[A-Z0-9_-]{3,24}$/,
  passageId: /^[A-Za-z0-9_-]{4,64}$/,
  cutoffDate: /^\d{4}-\d{2}-\d{2}$/,
} as const;

const VALID_CATEGORIES = new Set<IpRevVehicleCategory>(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']);
const VALID_MODALITIES = new Set<IpRevAccountModality>(['PREPAGO', 'POSPAGO']);
const VALID_LIST_STATES = new Set<IpRevControlListState>([
  'PENDING_AUTHORIZATION',
  'POSITIVE_LIST',
  'NEGATIVE_LIST',
  'SUSPENDED',
]);
const VALID_CHANNELS = new Set<IpRevIdentificationChannel>([
  'RFID_ISO18000_63',
  'VIRTUAL_QR_BACKUP',
  'OPTICAL_ALPR_READY',
]);
const VALID_DISCREPANCY_TYPES = new Set<IpRevDiscrepancyType>([
  'DUPLICATE_CHARGE',
  'OVERCHARGE_ART27',
  'CATEGORY_MISMATCH',
  'ANTENNA_MISREAD',
  'UNRECOGNIZED_PASSAGE',
]);

export function sanitizePlate(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('La placa es obligatoria.');
  }
  const clean = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!IPREV_PATTERNS.plate.test(clean)) {
    throw new Error('Placa colombiana inválida. Formato esperado: ABC123 o ABC12D.');
  }
  return clean;
}

export function sanitizeCategory(value: unknown): IpRevVehicleCategory {
  if (typeof value !== 'string' || !VALID_CATEGORIES.has(value as IpRevVehicleCategory)) {
    throw new Error('Categoría vehicular INVIAS inválida (debe estar entre I y VII).');
  }
  return value as IpRevVehicleCategory;
}

export function sanitizeModality(value: unknown): IpRevAccountModality {
  if (value === undefined || value === null || value === '') return 'PREPAGO';
  if (typeof value !== 'string' || !VALID_MODALITIES.has(value as IpRevAccountModality)) {
    throw new Error('Modalidad de cuenta inválida (PREPAGO o POSPAGO).');
  }
  return value as IpRevAccountModality;
}

export function sanitizeControlListState(value: unknown): IpRevControlListState {
  if (typeof value !== 'string' || !VALID_LIST_STATES.has(value as IpRevControlListState)) {
    throw new Error('Estado de lista de control IP/REV inválido.');
  }
  return value as IpRevControlListState;
}

export function sanitizeChannel(value: unknown): IpRevIdentificationChannel {
  if (value === undefined || value === null || value === '') return 'RFID_ISO18000_63';
  if (typeof value !== 'string' || !VALID_CHANNELS.has(value as IpRevIdentificationChannel)) {
    throw new Error('Canal de identificación vehicular inválido.');
  }
  return value as IpRevIdentificationChannel;
}

export function sanitizeDiscrepancyType(value: unknown): IpRevDiscrepancyType {
  if (typeof value !== 'string' || !VALID_DISCREPANCY_TYPES.has(value as IpRevDiscrepancyType)) {
    throw new Error('Tipo de discrepancia PQRS/OBIP inválido.');
  }
  return value as IpRevDiscrepancyType;
}

export function sanitizeCopAmount(value: unknown, fieldName: string, min = 0, max = 50_000_000): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new Error(`${fieldName} debe ser un valor numérico en COP entre ${min} y ${max}.`);
  }
  return Math.round(num);
}

export function sanitizeText(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen);
}

export function sanitizeHexId(value: unknown, pattern: RegExp, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} es obligatorio.`);
  }
  const clean = value.trim().toUpperCase().replace(/[^0-9A-F]/g, '');
  if (!pattern.test(clean)) {
    throw new Error(`${label} no cumple el formato hexadecimal ISO/IEC 18000-63 requerido.`);
  }
  return clean;
}

/**
 * Calcula CRC-16/CCITT-FALSE sobre la trama EPC hexadecimal (Anexo 1 Técnico ISO/IEC 18000-63).
 */
export function computeIso1800063Crc16(epcHex: string): string {
  const clean = epcHex.trim().toUpperCase();
  let crc = 0xffff;
  for (let i = 0; i < clean.length; i += 2) {
    const byte = parseInt(clean.slice(i, i + 2), 16);
    if (Number.isNaN(byte)) continue;
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Valida una URL de pasarela externa IP/REV contra SSRF antes de habilitar tráfico saliente.
 * Requiere HTTPS estricto y bloquea direcciones loopback o redes privadas RFC 1918 / link-local.
 */
export function validateAuthorizedGatewayUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('IPREV_GATEWAY_BASE_URL no es una URL válida.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('IPREV_GATEWAY_BASE_URL debe usar protocolo HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  const forbiddenPatterns = [
    /^localhost$/,
    /^127\./,
    /^0\.0\.0\.0$/,
    /^::1$/,
    /^10\./,
    /^169\.254\./,
    /^192\.168\./,
    /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
    /\.local$/,
    /\.internal$/,
  ];
  if (forbiddenPatterns.some((re) => re.test(host))) {
    throw new Error('IPREV_GATEWAY_BASE_URL no puede apuntar a direcciones locales o privadas.');
  }
  return parsed;
}
