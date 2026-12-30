import type { PaymentMethod, VehicleCategory } from '../../types/tropass';

/**
 * Contratos desacoplados para integración futura con plataformas externas
 * (Interoperabilidad IP/REV Colpass, RUNT, pasarelas PSE/Nequi/Daviplata y flotas ERP).
 */

export type TroPassDomainEventType =
  | 'vehicle.registered'
  | 'credential.issued'
  | 'credential.tag_requested'
  | 'credential.tag_link_submitted'
  | 'credential.suspended'
  | 'credential.reactivated'
  | 'credential.alpr_updated'
  | 'rfid.linked'
  | 'rfid.status_changed'
  | 'wallet.recharged'
  | 'wallet.auto_recharged'
  | 'toll.paid';

export interface TroPassWebhookEvent<TPayload = Record<string, unknown>> {
  eventId: string;
  eventType: TroPassDomainEventType;
  occurredAt: string;
  apiVersion: '2026-01';
  source: 'tropass-core';
  payload: TPayload;
}

export interface ExternalAdapterConfig {
  baseUrl?: string;
  timeoutMs: number;
  mode: 'standalone' | 'external-api';
}

export interface PaymentAuthorizationRequest {
  userId: string;
  amountCop: number;
  method: PaymentMethod;
  idempotencyKey: string;
}

export interface PaymentAuthorizationResponse {
  approved: boolean;
  authorizationCode: string;
  providerReference: string;
  timestamp: string;
}

export interface TollPassageClearanceRequest {
  userId: string;
  vehicleId: string;
  plate: string;
  category: VehicleCategory;
  credentialCode: string;
  rfidTagCode: string;
  rfidConfirmedByProvider: boolean;
  alprAuthorizedByProvider?: boolean;
  tollPlaceId: string;
  tollName: string;
  tariffCop: number;
}

export interface TollPassageClearanceResponse {
  cleared: boolean;
  passageReference: string;
  laneMode: 'RFID' | 'QR_BACKUP' | 'ALPR';
  timestamp: string;
}

/**
 * Contrato oficial para proveedores autorizados de TAG físico RFID (Intermediadores IP/REV).
 * La emisión real y confirmación de activación provienen exclusivamente del proveedor autorizado.
 */
export interface PhysicalTagRequestPayload {
  credentialId: string;
  credentialCode: string;
  ownerId: string;
  plate: string;
  category: VehicleCategory;
  preferredProvider: string;
  deliveryCity: string;
}

export interface PhysicalTagRequestReceipt {
  requestId: string;
  acceptedByCore: boolean;
  providerConfirmed: false; // Nunca se confirma localmente sin webhook/API oficial del proveedor
  providerStatus: 'REQUESTED';
  message: string;
}

export interface PhysicalTagLinkSubmission {
  credentialId: string;
  credentialCode: string;
  plate: string;
  tagReference: string;
  providerName: string;
}

export interface PhysicalTagLinkReceipt {
  tagReference: string;
  providerConfirmed: false;
  providerStatus: 'PENDING_PROVIDER_CONFIRMATION';
  message: string;
}

export interface ITagProviderAdapter {
  readonly providerId: string;
  submitTagIssuanceRequest(req: PhysicalTagRequestPayload): Promise<PhysicalTagRequestReceipt>;
  submitTagReferenceForVerification(req: PhysicalTagLinkSubmission): Promise<PhysicalTagLinkReceipt>;
}

/**
 * Contrato desacoplado para reconocimiento óptico autorizado de placas (ALPR / ANPR).
 * Permite incorporar lectura vehicular en pórticos Free-Flow o cámaras concesionadas
 * sin depender exclusivamente de un TAG físico RFID.
 */
export interface PlateRecognitionMatchRequest {
  detectedPlate: string;
  confidenceScore: number;
  cameraNodeId: string;
  tollPlaceId: string;
  capturedAtIso: string;
}

export interface PlateRecognitionMatchResult {
  authorized: boolean;
  matchedCredentialId?: string;
  matchedCredentialCode?: string;
  rejectionReason?: 'PROVIDER_NOT_CONNECTED' | 'CREDENTIAL_SUSPENDED' | 'ALPR_NOT_OPTED_IN' | 'NO_MATCH';
}

export interface IPlateRecognitionAdapter {
  readonly recognitionProviderId: string;
  readonly isProviderAuthorized: boolean;
  resolveAuthorizedPlatePass(req: PlateRecognitionMatchRequest): Promise<PlateRecognitionMatchResult>;
}

export interface IPaymentGatewayAdapter {
  readonly providerId: string;
  authorizeRecharge(req: PaymentAuthorizationRequest): Promise<PaymentAuthorizationResponse>;
}

export interface ITollInteroperabilityAdapter {
  readonly networkId: string;
  clearTollPassage(req: TollPassageClearanceRequest): Promise<TollPassageClearanceResponse>;
}

export interface ExternalIntegrationSpec {
  id: string;
  name: string;
  standard: string;
  endpointPath: string;
  method: 'POST' | 'GET' | 'PUT';
  purpose: string;
}

export const EXTERNAL_API_ROADMAP: ExternalIntegrationSpec[] = [
  {
    id: 'ip-rev',
    name: 'Interoperabilidad Peajes IP/REV',
    standard: 'REST / JSON · Resolución MinTransporte',
    endpointPath: '/v1/tolls/passages/clear',
    method: 'POST',
    purpose: 'Conciliación de pasos RFID y tarifas dinámicas con operadores concesionados.',
  },
  {
    id: 'tag-provider',
    name: 'Confirmación de TAG Físico Autorizado',
    standard: 'REST / Webhook Firmado · Proveedor IP/REV',
    endpointPath: '/v1/credentials/{credentialId}/tag-confirmation',
    method: 'POST',
    purpose: 'Recepción de confirmación oficial de emisión y activación del TAG físico sin simulación local.',
  },
  {
    id: 'alpr-optical',
    name: 'Reconocimiento Óptico de Placas (ALPR/ANPR)',
    standard: 'REST / CloudEvents · Pórticos Autorizados',
    endpointPath: '/v1/credentials/alpr/resolve',
    method: 'POST',
    purpose: 'Identificación vehicular por lectura de placa autorizada independiente del TAG RFID.',
  },
  {
    id: 'runt-sync',
    name: 'Validación Vehicular RUNT',
    standard: 'REST / OAuth2',
    endpointPath: '/v1/vehicles/{plate}/verify',
    method: 'GET',
    purpose: 'Verificación de placa, marca, modelo, categoría vehicular y estado SOAT.',
  },
  {
    id: 'pse-wallet',
    name: 'Pasarela PSE / Nequi / Daviplata',
    standard: 'REST / Webhooks Firmados HMAC',
    endpointPath: '/v1/wallet/recharges/authorize',
    method: 'POST',
    purpose: 'Recargas inmediatas y recargas automáticas por débito bancario en Colombia.',
  },
  {
    id: 'fleet-webhooks',
    name: 'Webhooks Corporativos y Flotas',
    standard: 'HTTP Webhook · CloudEvents',
    endpointPath: '/v1/webhooks/subscriptions',
    method: 'POST',
    purpose: 'Envío de eventos en tiempo real (credential.issued, toll.paid, wallet.recharged) a ERPs.',
  },
];

type EventListener = (event: TroPassWebhookEvent) => void;

class TroPassEventBus {
  private listeners: Set<EventListener> = new Set();
  private recentEvents: TroPassWebhookEvent[] = [];

  subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit<T extends Record<string, unknown>>(
    eventType: TroPassDomainEventType,
    payload: T
  ): TroPassWebhookEvent<T> {
    const event: TroPassWebhookEvent<T> = {
      eventId: `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      eventType,
      occurredAt: new Date().toISOString(),
      apiVersion: '2026-01',
      source: 'tropass-core',
      payload,
    };
    this.recentEvents = [event, ...this.recentEvents].slice(0, 20);
    this.listeners.forEach((cb) => cb(event));
    return event;
  }

  getRecentEvents(): TroPassWebhookEvent[] {
    return this.recentEvents;
  }
}

export const troPassEventBus = new TroPassEventBus();
