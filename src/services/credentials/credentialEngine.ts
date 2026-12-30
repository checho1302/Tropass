import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  VALIDATION_RULES,
  type AlprProviderStatus,
  type IdentificationMode,
  type TagProviderStatus,
  type Vehicle,
  type VirtualCredential,
} from '../../types/tropass';
import {
  troPassEventBus,
  type IPlateRecognitionAdapter,
  type ITagProviderAdapter,
  type PhysicalTagLinkReceipt,
  type PhysicalTagLinkSubmission,
  type PhysicalTagRequestPayload,
  type PhysicalTagRequestReceipt,
  type PlateRecognitionMatchRequest,
  type PlateRecognitionMatchResult,
} from '../api/contracts';

function generateEngineId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `${prefix}_${Date.now().toString(36).toUpperCase()}_${rand}`;
}

function generateRequestTrackingCode(): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  return `SOL-TAG-${stamp}-${rand}`;
}

/**
 * Adaptador honesto por defecto para solicitudes de TAG físico.
 * Registra la solicitud o referencia en estado pendiente; JAMÁS simula emisión oficial ni activación real.
 */
class PendingVerificationTagProviderAdapter implements ITagProviderAdapter {
  readonly providerId = 'tropass-pending-provider-gateway';

  async submitTagIssuanceRequest(
    req: PhysicalTagRequestPayload
  ): Promise<PhysicalTagRequestReceipt> {
    return {
      requestId: generateRequestTrackingCode(),
      acceptedByCore: true,
      providerConfirmed: false,
      providerStatus: 'REQUESTED',
      message: `Solicitud registrada para ${req.plate}. La emisión oficial y activación del TAG físico requieren confirmación del proveedor autorizado.`,
    };
  }

  async submitTagReferenceForVerification(
    req: PhysicalTagLinkSubmission
  ): Promise<PhysicalTagLinkReceipt> {
    return {
      tagReference: req.tagReference,
      providerConfirmed: false,
      providerStatus: 'PENDING_PROVIDER_CONFIRMATION',
      message: `Referencia ${req.tagReference} registrada. Queda en espera de validación oficial por parte de ${req.providerName || 'el proveedor autorizado'}.`,
    };
  }
}

/**
 * Adaptador preparado para integración futura con reconocimiento óptico de placas (ALPR / ANPR).
 * No autoriza pasos ópticos reales hasta conectar un proveedor autorizado.
 */
class ReadyStatePlateRecognitionAdapter implements IPlateRecognitionAdapter {
  readonly recognitionProviderId = 'tropass-alpr-standby';
  readonly isProviderAuthorized = false;

  async resolveAuthorizedPlatePass(
    _req: PlateRecognitionMatchRequest
  ): Promise<PlateRecognitionMatchResult> {
    return {
      authorized: false,
      rejectionReason: 'PROVIDER_NOT_CONNECTED',
    };
  }
}

export interface IdentificationChannelDescriptor {
  channel: 'VIRTUAL_QR' | 'PHYSICAL_RFID' | 'OPTICAL_ALPR';
  label: string;
  availableNow: boolean;
  statusLabel: string;
  detail: string;
}

export class TroPassCredentialEngine {
  private tagProviderAdapter: ITagProviderAdapter;
  private plateRecognitionAdapter: IPlateRecognitionAdapter;

  constructor(
    tagProviderAdapter: ITagProviderAdapter = new PendingVerificationTagProviderAdapter(),
    plateRecognitionAdapter: IPlateRecognitionAdapter = new ReadyStatePlateRecognitionAdapter()
  ) {
    this.tagProviderAdapter = tagProviderAdapter;
    this.plateRecognitionAdapter = plateRecognitionAdapter;
  }

  /**
   * Permite conectar en producción un proveedor autorizado de TAG IP/REV o reconocimiento óptico ALPR.
   */
  configureExternalProviders(providers: {
    tagProviderAdapter?: ITagProviderAdapter;
    plateRecognitionAdapter?: IPlateRecognitionAdapter;
  }): void {
    if (providers.tagProviderAdapter) {
      this.tagProviderAdapter = providers.tagProviderAdapter;
    }
    if (providers.plateRecognitionAdapter) {
      this.plateRecognitionAdapter = providers.plateRecognitionAdapter;
    }
  }

  /**
   * Construye el documento inicial de credencial virtual permanente para un vehículo.
   * Usado tanto al registrar un vehículo nuevo (en lote atómico) como al materializar
   * credenciales para vehículos preexistentes.
   */
  buildInitialCredentialPayload(params: {
    ownerId: string;
    vehicleId: string;
    credentialCode: string;
    plate: string;
    category: Vehicle['category'];
    walletBalance: number;
    initialTagReference?: string;
    initialProviderName?: string;
    alprOptIn?: boolean;
  }): { credentialId: string; data: Record<string, unknown> } {
    const credentialId = generateEngineId('cred');
    const cleanRef = (params.initialTagReference || '').trim().toUpperCase();
    const cleanProvider = (params.initialProviderName || '').trim().slice(0, VALIDATION_RULES.maxProviderName);

    if (cleanRef && !VALIDATION_RULES.rfidTagPattern.test(cleanRef)) {
      throw new Error('Referencia de TAG inválida. Usa entre 6 y 32 caracteres alfanuméricos o guiones.');
    }

    const tagProviderStatus: TagProviderStatus = cleanRef
      ? 'PENDING_PROVIDER_CONFIRMATION'
      : 'NOT_REQUESTED';

    const alprOptIn = Boolean(params.alprOptIn);
    const alprProviderStatus: AlprProviderStatus = alprOptIn
      ? 'READY_FOR_AUTHORIZED_LPR'
      : 'NOT_ENABLED';
    const identificationMode: IdentificationMode = alprOptIn
      ? 'MULTI_CHANNEL_READY'
      : 'QR_ONLY';

    return {
      credentialId,
      data: {
        id: credentialId,
        credentialCode: params.credentialCode,
        ownerId: params.ownerId,
        vehicleId: params.vehicleId,
        plate: params.plate,
        category: params.category,
        status: 'ACTIVE',
        suspensionReason: '',
        balanceSnapshot: Math.max(0, Math.min(VALIDATION_RULES.maxWalletBalance, Math.round(params.walletBalance))),
        tagReference: cleanRef,
        tagProviderStatus,
        tagProviderName: cleanRef ? cleanProvider || 'Proveedor IP/REV autorizado' : '',
        tagRequestId: '',
        identificationMode,
        alprOptIn,
        alprProviderStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    };
  }

  /**
   * Emite y almacena permanentemente una credencial virtual para un vehículo existente
   * que aún no tenga registro en /users/{uid}/credentials.
   */
  async issueCredentialForExistingVehicle(
    ownerId: string,
    vehicle: Vehicle,
    walletBalance: number
  ): Promise<string> {
    const initialRef =
      vehicle.rfidTagCode && VALIDATION_RULES.rfidTagPattern.test(vehicle.rfidTagCode)
        ? vehicle.rfidTagCode
        : '';

    const { credentialId, data } = this.buildInitialCredentialPayload({
      ownerId,
      vehicleId: vehicle.id,
      credentialCode: vehicle.credentialCode,
      plate: vehicle.plate,
      category: vehicle.category,
      walletBalance,
      initialTagReference: initialRef,
    });

    const path = `users/${ownerId}/credentials/${credentialId}`;
    const notifId = generateEngineId('ntf');

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', ownerId, 'credentials', credentialId), data);
      batch.set(doc(db, 'users', ownerId, 'notifications', notifId), {
        id: notifId,
        userId: ownerId,
        category: 'VEHICLE',
        title: `Credencial virtual emitida · ${vehicle.plate}`,
        message: `La credencial ${vehicle.credentialCode} quedó almacenada permanentemente en el motor TroPass.`,
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      troPassEventBus.emit('credential.issued', {
        credentialId,
        credentialCode: vehicle.credentialCode,
        vehicleId: vehicle.id,
        plate: vehicle.plate,
      });

      return credentialId;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  /**
   * Registra una solicitud formal de TAG físico para una credencial.
   * No simula emisión oficial ni activa el TAG sin confirmación del proveedor autorizado.
   */
  async requestPhysicalTag(
    ownerId: string,
    credential: VirtualCredential,
    vehicle: Vehicle,
    details: { preferredProvider: string; deliveryCity: string }
  ): Promise<PhysicalTagRequestReceipt> {
    if (credential.status === 'SUSPENDED') {
      throw new Error('Reactiva la credencial virtual antes de solicitar un TAG físico.');
    }

    const providerName = (details.preferredProvider || 'Operador IP/REV autorizado')
      .trim()
      .slice(0, VALIDATION_RULES.maxProviderName);
    const deliveryCity = (details.deliveryCity || 'Bogotá D.C.').trim().slice(0, 60);

    const receipt = await this.tagProviderAdapter.submitTagIssuanceRequest({
      credentialId: credential.id,
      credentialCode: credential.credentialCode,
      ownerId,
      plate: credential.plate,
      category: credential.category,
      preferredProvider: providerName,
      deliveryCity,
    });

    const path = `users/${ownerId}/credentials/${credential.id}`;
    const notifId = generateEngineId('ntf');

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', ownerId, 'credentials', credential.id), {
        tagReference: credential.tagReference,
        tagProviderStatus: 'REQUESTED',
        tagProviderName: providerName,
        tagRequestId: receipt.requestId,
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'users', ownerId, 'vehicles', vehicle.id), {
        rfidTagCode: vehicle.rfidTagCode,
        rfidStatus: 'REQUESTED',
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', ownerId, 'notifications', notifId), {
        id: notifId,
        userId: ownerId,
        category: 'RFID',
        title: `Solicitud de TAG registrada · ${credential.plate}`,
        message: `Radicado ${receipt.requestId} con ${providerName}. Pendiente de emisión y confirmación oficial del proveedor.`,
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      troPassEventBus.emit('credential.tag_requested', {
        credentialId: credential.id,
        credentialCode: credential.credentialCode,
        plate: credential.plate,
        requestId: receipt.requestId,
        providerName,
      });

      return receipt;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  /**
   * Registra la referencia de un TAG físico existente para verificación con el proveedor autorizado.
   * Mantiene estado PENDING_PROVIDER_CONFIRMATION hasta recibir confirmación oficial externa.
   */
  async submitPhysicalTagReference(
    ownerId: string,
    credential: VirtualCredential,
    vehicle: Vehicle,
    rawTagReference: string,
    providerName: string
  ): Promise<PhysicalTagLinkReceipt> {
    if (credential.status === 'SUSPENDED') {
      throw new Error('Reactiva la credencial virtual antes de vincular una referencia de TAG.');
    }

    const cleanTagRef = rawTagReference.trim().toUpperCase();
    if (!VALIDATION_RULES.rfidTagPattern.test(cleanTagRef)) {
      throw new Error(
        'Referencia de TAG inválida. Ingresa entre 6 y 32 caracteres (letras, números o guiones, ej. TAG-COL-904218).'
      );
    }

    const cleanProvider = (providerName || 'Operador IP/REV autorizado')
      .trim()
      .slice(0, VALIDATION_RULES.maxProviderName);

    const receipt = await this.tagProviderAdapter.submitTagReferenceForVerification({
      credentialId: credential.id,
      credentialCode: credential.credentialCode,
      plate: credential.plate,
      tagReference: cleanTagRef,
      providerName: cleanProvider,
    });

    const path = `users/${ownerId}/credentials/${credential.id}`;
    const notifId = generateEngineId('ntf');

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', ownerId, 'credentials', credential.id), {
        tagReference: cleanTagRef,
        tagProviderStatus: 'PENDING_PROVIDER_CONFIRMATION',
        tagProviderName: cleanProvider,
        tagRequestId: credential.tagRequestId,
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'users', ownerId, 'vehicles', vehicle.id), {
        rfidTagCode: cleanTagRef,
        rfidStatus: 'PENDING_CONFIRMATION',
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', ownerId, 'notifications', notifId), {
        id: notifId,
        userId: ownerId,
        category: 'RFID',
        title: `Referencia TAG en validación · ${credential.plate}`,
        message: `TAG ${cleanTagRef} asociado para verificación con ${cleanProvider}. No se activará hasta confirmación oficial.`,
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      troPassEventBus.emit('credential.tag_link_submitted', {
        credentialId: credential.id,
        credentialCode: credential.credentialCode,
        plate: credential.plate,
        tagReference: cleanTagRef,
        providerName: cleanProvider,
      });

      return receipt;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  /**
   * Desvincula o suspende la referencia del TAG físico en la credencial sin activar ni emitir nada.
   */
  async clearOrSuspendTagReference(
    ownerId: string,
    credential: VirtualCredential,
    vehicle: Vehicle,
    mode: 'UNLINK' | 'SUSPEND_TAG'
  ): Promise<void> {
    const path = `users/${ownerId}/credentials/${credential.id}`;
    const notifId = generateEngineId('ntf');
    const nextTagStatus: TagProviderStatus = mode === 'UNLINK' ? 'NOT_REQUESTED' : 'SUSPENDED';
    const nextVehicleRfidStatus = mode === 'UNLINK' ? 'UNLINKED' : 'BLOCKED';
    const nextRef = mode === 'UNLINK' ? '' : credential.tagReference;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', ownerId, 'credentials', credential.id), {
        tagReference: nextRef,
        tagProviderStatus: nextTagStatus,
        tagProviderName: mode === 'UNLINK' ? '' : credential.tagProviderName,
        tagRequestId: mode === 'UNLINK' ? '' : credential.tagRequestId,
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'users', ownerId, 'vehicles', vehicle.id), {
        rfidTagCode: nextRef,
        rfidStatus: nextVehicleRfidStatus,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', ownerId, 'notifications', notifId), {
        id: notifId,
        userId: ownerId,
        category: 'RFID',
        title:
          mode === 'UNLINK'
            ? `Referencia TAG retirada · ${credential.plate}`
            : `TAG suspendido preventivamente · ${credential.plate}`,
        message:
          mode === 'UNLINK'
            ? `Se retiró la referencia de TAG físico de la credencial ${credential.credentialCode}.`
            : `Se marcó la referencia ${credential.tagReference || 'TAG'} como suspendida por seguridad.`,
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  /**
   * Suspende el servicio de la credencial virtual (y pausa el vehículo asociado atómicamente).
   */
  async suspendCredentialService(
    ownerId: string,
    credential: VirtualCredential,
    vehicle: Vehicle | undefined,
    reason?: string
  ): Promise<void> {
    const cleanReason = (reason || 'Suspensión voluntaria por el propietario')
      .trim()
      .slice(0, VALIDATION_RULES.maxSuspensionReason);
    const path = `users/${ownerId}/credentials/${credential.id}`;
    const notifId = generateEngineId('ntf');

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', ownerId, 'credentials', credential.id), {
        status: 'SUSPENDED',
        suspensionReason: cleanReason,
        updatedAt: serverTimestamp(),
      });

      if (vehicle) {
        batch.update(doc(db, 'users', ownerId, 'vehicles', vehicle.id), {
          status: 'PAUSED',
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'users', ownerId, 'notifications', notifId), {
        id: notifId,
        userId: ownerId,
        category: 'VEHICLE',
        title: `Servicio suspendido · ${credential.plate}`,
        message: `La credencial ${credential.credentialCode} fue suspendida (${cleanReason}). No se autorizarán débitos en peajes.`,
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      troPassEventBus.emit('credential.suspended', {
        credentialId: credential.id,
        credentialCode: credential.credentialCode,
        plate: credential.plate,
        reason: cleanReason,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  /**
   * Reactiva una credencial virtual suspendida (y reactiva su vehículo asociado).
   */
  async reactivateCredentialService(
    ownerId: string,
    credential: VirtualCredential,
    vehicle: Vehicle | undefined
  ): Promise<void> {
    const path = `users/${ownerId}/credentials/${credential.id}`;
    const notifId = generateEngineId('ntf');

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', ownerId, 'credentials', credential.id), {
        status: 'ACTIVE',
        suspensionReason: '',
        updatedAt: serverTimestamp(),
      });

      if (vehicle) {
        batch.update(doc(db, 'users', ownerId, 'vehicles', vehicle.id), {
          status: 'ACTIVE',
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'users', ownerId, 'notifications', notifId), {
        id: notifId,
        userId: ownerId,
        category: 'VEHICLE',
        title: `Servicio reactivado · ${credential.plate}`,
        message: `La credencial ${credential.credentialCode} vuelve a estar activa para movilidad electrónica.`,
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      troPassEventBus.emit('credential.reactivated', {
        credentialId: credential.id,
        credentialCode: credential.credentialCode,
        plate: credential.plate,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  /**
   * Configura la preparación futura de la credencial para reconocimiento óptico autorizado de placas (ALPR/ANPR),
   * desacoplado del TAG físico RFID. Nunca marca el canal como AUTHORIZED_ACTIVE sin autorización externa.
   */
  async setAlprReadiness(
    ownerId: string,
    credential: VirtualCredential,
    optIn: boolean
  ): Promise<void> {
    const path = `users/${ownerId}/credentials/${credential.id}`;
    const nextAlprStatus: AlprProviderStatus =
      credential.alprProviderStatus === 'AUTHORIZED_ACTIVE' && optIn
        ? 'AUTHORIZED_ACTIVE'
        : optIn
          ? 'READY_FOR_AUTHORIZED_LPR'
          : 'NOT_ENABLED';
    const nextMode: IdentificationMode = optIn ? 'MULTI_CHANNEL_READY' : 'QR_ONLY';

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', ownerId, 'credentials', credential.id), {
        alprOptIn: optIn,
        alprProviderStatus: nextAlprStatus,
        identificationMode: nextMode,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      troPassEventBus.emit('credential.alpr_updated', {
        credentialId: credential.id,
        credentialCode: credential.credentialCode,
        plate: credential.plate,
        alprOptIn: optIn,
        alprProviderStatus: nextAlprStatus,
        identificationMode: nextMode,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  /**
   * Describe con transparencia el estado real de cada canal de identificación de la credencial.
   */
  getEffectiveIdentificationChannels(
    credential: VirtualCredential
  ): IdentificationChannelDescriptor[] {
    const isActive = credential.status === 'ACTIVE';

    const rfidMap: Record<TagProviderStatus, { statusLabel: string; detail: string; available: boolean }> = {
      NOT_REQUESTED: {
        statusLabel: 'No solicitado',
        detail: 'Puedes solicitar un TAG físico o registrar la referencia de uno emitido por un operador autorizado.',
        available: false,
      },
      REQUESTED: {
        statusLabel: 'Solicitud registrada',
        detail: `Radicado ${credential.tagRequestId || 'en trámite'} · Pendiente de emisión y confirmación por ${credential.tagProviderName || 'proveedor autorizado'}.`,
        available: false,
      },
      PENDING_PROVIDER_CONFIRMATION: {
        statusLabel: 'Pendiente confirmación',
        detail: `Referencia ${credential.tagReference} en espera de validación oficial por ${credential.tagProviderName || 'proveedor autorizado'}.`,
        available: false,
      },
      CONFIRMED_BY_PROVIDER: {
        statusLabel: 'Confirmado por proveedor',
        detail: `TAG ${credential.tagReference} habilitado oficialmente por ${credential.tagProviderName || 'operador IP/REV'}.`,
        available: isActive,
      },
      SUSPENDED: {
        statusLabel: 'TAG suspendido',
        detail: 'Referencia física suspendida preventivamente por el propietario.',
        available: false,
      },
    };

    const alprMap: Record<AlprProviderStatus, { statusLabel: string; detail: string; available: boolean }> = {
      NOT_ENABLED: {
        statusLabel: 'Desactivado',
        detail: 'Activa la preparación óptica para habilitar lectura de placa cuando un operador autorizado se conecte.',
        available: false,
      },
      READY_FOR_AUTHORIZED_LPR: {
        statusLabel: 'Preparado para operador',
        detail: `Placa ${credential.plate} lista en arquitectura multicanal. Requiere autorización oficial de pórtico/operador ALPR.`,
        available: false,
      },
      AUTHORIZED_ACTIVE: {
        statusLabel: 'Autorizado activo',
        detail: 'Lectura óptica de placa confirmada por operador concesionado.',
        available: isActive && this.plateRecognitionAdapter.isProviderAuthorized,
      },
    };

    const rfidInfo = rfidMap[credential.tagProviderStatus];
    const alprInfo = alprMap[credential.alprProviderStatus];

    return [
      {
        channel: 'VIRTUAL_QR',
        label: 'Credencial Virtual TroPass (QR)',
        availableNow: isActive,
        statusLabel: isActive ? 'Activa' : 'Suspendida',
        detail: isActive
          ? `Identificador ${credential.credentialCode} operativo para respaldo y validación digital.`
          : 'Servicio suspendido por el propietario.',
      },
      {
        channel: 'PHYSICAL_RFID',
        label: 'TAG Físico RFID (IP/REV)',
        availableNow: rfidInfo.available,
        statusLabel: rfidInfo.statusLabel,
        detail: rfidInfo.detail,
      },
      {
        channel: 'OPTICAL_ALPR',
        label: 'Reconocimiento de Placas (ALPR)',
        availableNow: alprInfo.available,
        statusLabel: alprInfo.statusLabel,
        detail: alprInfo.detail,
      },
    ];
  }
}

export const credentialEngine = new TroPassCredentialEngine();
