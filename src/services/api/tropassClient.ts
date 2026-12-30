import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  formatCOP,
  VALIDATION_RULES,
  type DocumentType,
  type PaymentMethod,
  type RfidStatus,
  type Transaction,
  type TransactionPaymentMethod,
  type UserProfile,
  type Vehicle,
  type VehicleCategory,
  type VehicleServiceType,
  type VehicleSpendingLimit,
  type VehicleStatus,
  type VirtualCredential,
} from '../../types/tropass';
import { credentialEngine } from '../credentials/credentialEngine';
import { walletBackendClient } from './walletBackendClient';
import {
  troPassEventBus,
  type IPaymentGatewayAdapter,
  type ITollInteroperabilityAdapter,
  type PaymentAuthorizationRequest,
  type PaymentAuthorizationResponse,
  type TollPassageClearanceRequest,
  type TollPassageClearanceResponse,
} from './contracts';

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `${prefix}_${Date.now().toString(36).toUpperCase()}_${rand}`;
}

function generateReference(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase().slice(-5)}-${rand}`;
}

export function generateCredentialCode(plate: string): string {
  const cleanPlate = plate.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase().replace(/[^A-Z0-9]/g, 'X');
  return `TP-CO-${cleanPlate}${rand.slice(0, 6)}`;
}

/**
 * Adaptadores independientes por defecto (reemplazables por clientes HTTP externos)
 */
class StandalonePaymentAdapter implements IPaymentGatewayAdapter {
  readonly providerId = 'tropass-standalone-pay';

  async authorizeRecharge(req: PaymentAuthorizationRequest): Promise<PaymentAuthorizationResponse> {
    if (req.amountCop < 10000 || req.amountCop > 50000000) {
      throw new Error('El monto de recarga debe estar entre $10.000 y $50.000.000 COP.');
    }
    return {
      approved: true,
      authorizationCode: generateReference('AUT'),
      providerReference: generateReference(req.method),
      timestamp: new Date().toISOString(),
    };
  }
}

class StandaloneTollAdapter implements ITollInteroperabilityAdapter {
  readonly networkId = 'tropass-colombia-iprev';

  async clearTollPassage(req: TollPassageClearanceRequest): Promise<TollPassageClearanceResponse> {
    const laneMode =
      req.rfidTagCode && req.rfidConfirmedByProvider
        ? 'RFID'
        : req.alprAuthorizedByProvider
          ? 'ALPR'
          : 'QR_BACKUP';
    return {
      cleared: true,
      passageReference: generateReference('PJ'),
      laneMode,
      timestamp: new Date().toISOString(),
    };
  }
}

export interface RegisterVehicleInput {
  plate: string;
  brand: string;
  model: string;
  year: number;
  color: string;
  serviceType: VehicleServiceType;
  category: VehicleCategory;
  rfidTagCode?: string;
  tagProviderName?: string;
  alprOptIn?: boolean;
  walletBalance?: number;
}

export interface ProcessTollInput {
  vehicle: Vehicle;
  credential?: VirtualCredential | null;
  allCredentials?: VirtualCredential[];
  spendingLimit?: VehicleSpendingLimit | null;
  recentTransactions?: Transaction[];
  profile: UserProfile;
  tollName: string;
  tollPlaceId: string;
  tollAddress: string;
  tariffCop: number;
}

export interface ProcessTollResult {
  newBalance: number;
  autoRecharged: boolean;
  autoRechargeAmount: number;
  referenceCode: string;
  laneMode: 'RFID' | 'QR_BACKUP' | 'ALPR';
}

export class TroPassApiClient {
  private paymentAdapter: IPaymentGatewayAdapter;
  private tollAdapter: ITollInteroperabilityAdapter;

  constructor(
    paymentAdapter: IPaymentGatewayAdapter = new StandalonePaymentAdapter(),
    tollAdapter: ITollInteroperabilityAdapter = new StandaloneTollAdapter()
  ) {
    this.paymentAdapter = paymentAdapter;
    this.tollAdapter = tollAdapter;
  }

  /**
   * Permite inyectar adaptadores HTTP externos (IP/REV, PSE, Nequi) en tiempo de ejecución.
   */
  configureAdapters(adapters: {
    paymentAdapter?: IPaymentGatewayAdapter;
    tollAdapter?: ITollInteroperabilityAdapter;
  }): void {
    if (adapters.paymentAdapter) this.paymentAdapter = adapters.paymentAdapter;
    if (adapters.tollAdapter) this.tollAdapter = adapters.tollAdapter;
  }

  async ensureUserProfile(user: {
    uid: string;
    displayName: string | null;
    email: string | null;
  }): Promise<void> {
    const userPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) return;

      const batch = writeBatch(db);
      const safeName = (user.displayName || user.email?.split('@')[0] || 'Conductor TroPass')
        .trim()
        .slice(0, VALIDATION_RULES.maxFullName);
      const safeEmail = (user.email || 'usuario@tropass.co').trim().slice(0, 150);

      batch.set(userRef, {
        uid: user.uid,
        fullName: safeName,
        email: safeEmail,
        documentType: 'CC' as DocumentType,
        documentNumber: '',
        phone: '',
        city: 'Bogotá D.C.',
        walletBalance: 0,
        autoPayEnabled: true,
        autoRechargeEnabled: false,
        autoRechargeThreshold: 30000,
        autoRechargeAmount: 50000,
        preferredPaymentMethod: 'PSE' as PaymentMethod,
        notifyTollPayments: true,
        notifyLowBalance: true,
        notifyPromotions: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const welcomeId = generateId('ntf');
      const notifRef = doc(db, 'users', user.uid, 'notifications', welcomeId);
      batch.set(notifRef, {
        id: welcomeId,
        userId: user.uid,
        category: 'SYSTEM',
        title: 'Bienvenido a TroPass Colombia',
        message:
          'Tu cuenta está activa. Registra tu vehículo para generar su credencial virtual permanente y recarga tu billetera.',
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }

  async updateUserProfile(
    uid: string,
    updates: {
      fullName: string;
      documentType: DocumentType;
      documentNumber: string;
      phone: string;
      city: string;
    }
  ): Promise<void> {
    const fullName = updates.fullName.trim().slice(0, VALIDATION_RULES.maxFullName);
    const documentNumber = updates.documentNumber.trim().replace(/[^a-zA-Z0-9-]/g, '').slice(0, 25);
    const phone = updates.phone.trim().replace(/[^0-9+\s-]/g, '').slice(0, 20);
    const city = updates.city.trim().slice(0, VALIDATION_RULES.maxCity);

    if (!fullName) {
      throw new Error('El nombre completo es obligatorio.');
    }

    const userPath = `users/${uid}`;
    try {
      await updateDoc(doc(db, 'users', uid), {
        fullName,
        documentType: updates.documentType,
        documentNumber,
        phone,
        city,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }

  async updateAutoSettings(
    uid: string,
    settings: {
      autoPayEnabled: boolean;
      autoRechargeEnabled: boolean;
      autoRechargeThreshold: number;
      autoRechargeAmount: number;
      preferredPaymentMethod: PaymentMethod;
    }
  ): Promise<void> {
    const threshold = Math.max(0, Math.min(5000000, Math.round(settings.autoRechargeThreshold)));
    const amount = Math.max(
      VALIDATION_RULES.minAutoRechargeAmount,
      Math.min(VALIDATION_RULES.maxAutoRechargeAmount, Math.round(settings.autoRechargeAmount))
    );

    const userPath = `users/${uid}`;
    try {
      await updateDoc(doc(db, 'users', uid), {
        autoPayEnabled: settings.autoPayEnabled,
        autoRechargeEnabled: settings.autoRechargeEnabled,
        autoRechargeThreshold: threshold,
        autoRechargeAmount: amount,
        preferredPaymentMethod: settings.preferredPaymentMethod,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }

  async updateNotificationPreferences(
    uid: string,
    prefs: {
      notifyTollPayments: boolean;
      notifyLowBalance: boolean;
      notifyPromotions: boolean;
    }
  ): Promise<void> {
    const userPath = `users/${uid}`;
    try {
      await updateDoc(doc(db, 'users', uid), {
        notifyTollPayments: prefs.notifyTollPayments,
        notifyLowBalance: prefs.notifyLowBalance,
        notifyPromotions: prefs.notifyPromotions,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }

  async registerVehicle(uid: string, input: RegisterVehicleInput): Promise<Vehicle> {
    const plate = input.plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!VALIDATION_RULES.platePattern.test(plate)) {
      throw new Error('Placa inválida. Usa formato colombiano (ej. ABC123 o ABC12D).');
    }

    const brand = input.brand.trim().slice(0, VALIDATION_RULES.maxBrand);
    const model = input.model.trim().slice(0, VALIDATION_RULES.maxModel);
    const color = input.color.trim().slice(0, VALIDATION_RULES.maxColor) || 'Blanco';
    const year = Math.max(VALIDATION_RULES.minYear, Math.min(VALIDATION_RULES.maxYear, Math.round(input.year)));

    if (!brand || !model) {
      throw new Error('Marca y modelo del vehículo son obligatorios.');
    }

    const cleanRfid = (input.rfidTagCode || '').trim().toUpperCase();
    let rfidStatus: RfidStatus = 'UNLINKED';
    if (cleanRfid) {
      if (!VALIDATION_RULES.rfidTagPattern.test(cleanRfid)) {
        throw new Error('Referencia TAG inválida. Usa entre 6 y 32 caracteres alfanuméricos o guiones.');
      }
      // Nunca se activa un TAG físico localmente sin confirmación oficial del proveedor
      rfidStatus = 'PENDING_CONFIRMATION';
    }

    const vehicleId = generateId('veh');
    const credentialCode = generateCredentialCode(plate);
    const notifId = generateId('ntf');
    const path = `users/${uid}/vehicles/${vehicleId}`;

    const { credentialId, data: credentialData } = credentialEngine.buildInitialCredentialPayload({
      ownerId: uid,
      vehicleId,
      credentialCode,
      plate,
      category: input.category,
      walletBalance: input.walletBalance ?? 0,
      initialTagReference: cleanRfid,
      initialProviderName: input.tagProviderName,
      alprOptIn: input.alprOptIn,
    });

    try {
      const batch = writeBatch(db);
      const vehicleData = {
        id: vehicleId,
        userId: uid,
        plate,
        brand,
        model,
        year,
        color,
        serviceType: input.serviceType,
        category: input.category,
        credentialCode,
        rfidTagCode: cleanRfid,
        rfidStatus,
        autoPayEnabled: true,
        status: 'ACTIVE' as VehicleStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      batch.set(doc(db, 'users', uid, 'vehicles', vehicleId), vehicleData);
      batch.set(doc(db, 'users', uid, 'credentials', credentialId), credentialData);
      batch.set(doc(db, 'users', uid, 'notifications', notifId), {
        id: notifId,
        userId: uid,
        category: 'VEHICLE',
        title: `Credencial generada · ${plate}`,
        message: cleanRfid
          ? `${brand} ${model} registrado con credencial ${credentialCode}. Referencia TAG ${cleanRfid} pendiente de confirmación del proveedor.`
          : `${brand} ${model} (Cat. ${input.category}) ya cuenta con credencial virtual permanente ${credentialCode}.`,
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      troPassEventBus.emit('vehicle.registered', {
        vehicleId,
        plate,
        category: input.category,
        credentialCode,
      });

      troPassEventBus.emit('credential.issued', {
        credentialId,
        credentialCode,
        vehicleId,
        plate,
        alprOptIn: Boolean(input.alprOptIn),
      });

      return {
        ...vehicleData,
        createdAt: undefined,
        updatedAt: undefined,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  async updateVehicleDetails(
    uid: string,
    vehicleId: string,
    input: {
      plate: string;
      brand: string;
      model: string;
      year: number;
      color: string;
      serviceType: VehicleServiceType;
      category: VehicleCategory;
    },
    linkedCredentialId?: string
  ): Promise<void> {
    const plate = input.plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!VALIDATION_RULES.platePattern.test(plate)) {
      throw new Error('Placa inválida. Usa formato colombiano (ej. ABC123 o ABC12D).');
    }

    const path = `users/${uid}/vehicles/${vehicleId}`;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', uid, 'vehicles', vehicleId), {
        plate,
        brand: input.brand.trim().slice(0, VALIDATION_RULES.maxBrand),
        model: input.model.trim().slice(0, VALIDATION_RULES.maxModel),
        year: Math.max(VALIDATION_RULES.minYear, Math.min(VALIDATION_RULES.maxYear, Math.round(input.year))),
        color: input.color.trim().slice(0, VALIDATION_RULES.maxColor) || 'Blanco',
        serviceType: input.serviceType,
        category: input.category,
        updatedAt: serverTimestamp(),
      });

      if (linkedCredentialId) {
        batch.update(doc(db, 'users', uid, 'credentials', linkedCredentialId), {
          plate,
          category: input.category,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async toggleVehicleSettings(
    uid: string,
    vehicleId: string,
    updates: { autoPayEnabled: boolean; status: VehicleStatus },
    linkedCredential?: VirtualCredential | null
  ): Promise<void> {
    const path = `users/${uid}/vehicles/${vehicleId}`;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', uid, 'vehicles', vehicleId), {
        autoPayEnabled: updates.autoPayEnabled,
        status: updates.status,
        updatedAt: serverTimestamp(),
      });

      if (linkedCredential) {
        batch.update(doc(db, 'users', uid, 'credentials', linkedCredential.id), {
          status: updates.status === 'ACTIVE' ? 'ACTIVE' : 'SUSPENDED',
          suspensionReason:
            updates.status === 'ACTIVE' ? '' : 'Vehículo pausado temporalmente por el propietario',
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async deleteVehicle(
    uid: string,
    vehicleId: string,
    linkedCredential?: VirtualCredential | null
  ): Promise<void> {
    const path = `users/${uid}/vehicles/${vehicleId}`;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', uid, 'vehicles', vehicleId));
      // Las credenciales virtuales son registros permanentes auditables: se suspenden en lugar de eliminarse
      if (linkedCredential) {
        batch.update(doc(db, 'users', uid, 'credentials', linkedCredential.id), {
          status: 'SUSPENDED',
          suspensionReason: 'Vehículo retirado de la flota por el propietario',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async saveVehicleSpendingLimit(
    uid: string,
    vehicle: Vehicle,
    config: {
      dailyLimitCop: number;
      monthlyLimitCop: number;
      perPassageMaxCop: number;
      alertAtPercent: number;
      blockWhenExceeded: boolean;
      enabled: boolean;
    },
    existing?: VehicleSpendingLimit | null
  ): Promise<void> {
    const dailyLimitCop = Math.max(0, Math.min(20_000_000, Math.round(config.dailyLimitCop)));
    const monthlyLimitCop = Math.max(0, Math.min(100_000_000, Math.round(config.monthlyLimitCop)));
    const perPassageMaxCop = Math.max(0, Math.min(5_000_000, Math.round(config.perPassageMaxCop)));
    const alertAtPercent = Math.max(50, Math.min(100, Math.round(config.alertAtPercent)));

    const path = `users/${uid}/vehicleLimits/${vehicle.id}`;
    const limitRef = doc(db, 'users', uid, 'vehicleLimits', vehicle.id);

    try {
      if (existing) {
        await updateDoc(limitRef, {
          plate: vehicle.plate,
          dailyLimitCop,
          monthlyLimitCop,
          perPassageMaxCop,
          alertAtPercent,
          blockWhenExceeded: config.blockWhenExceeded,
          enabled: config.enabled,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(limitRef, {
          vehicleId: vehicle.id,
          userId: uid,
          plate: vehicle.plate,
          dailyLimitCop,
          monthlyLimitCop,
          perPassageMaxCop,
          alertAtPercent,
          blockWhenExceeded: config.blockWhenExceeded,
          enabled: config.enabled,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, existing ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  }

  async deleteVehicleSpendingLimit(uid: string, vehicleId: string): Promise<void> {
    const path = `users/${uid}/vehicleLimits/${vehicleId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'vehicleLimits', vehicleId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  async rechargeWallet(
    profile: UserProfile,
    amountCop: number,
    method: PaymentMethod,
    credentials: VirtualCredential[] = [],
    externalConfirmation?: {
      referenceCode: string;
      subtitle?: string;
    }
  ): Promise<{ newBalance: number; referenceCode: string }> {
    const cleanAmount = Math.round(amountCop);
    let providerReference = externalConfirmation?.referenceCode || '';
    let subtitle = externalConfirmation?.subtitle || '';

    if (!providerReference) {
      const authResult = await this.paymentAdapter.authorizeRecharge({
        userId: profile.uid,
        amountCop: cleanAmount,
        method,
        idempotencyKey: generateId('idem'),
      });

      if (!authResult.approved) {
        throw new Error('La recarga no fue aprobada por el medio de pago.');
      }
      providerReference = authResult.providerReference;
      subtitle = `Autorización ${authResult.authorizationCode}`;
    }

    const safeRef = providerReference.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40) || generateReference('OP');
    const newBalance = Math.min(VALIDATION_RULES.maxWalletBalance, profile.walletBalance + cleanAmount);
    const txId = generateId('tx');
    const notifId = generateId('ntf');
    const path = `users/${profile.uid}`;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', profile.uid), {
        walletBalance: newBalance,
        updatedAt: serverTimestamp(),
      });

      // Sincroniza el snapshot de saldo en todas las credenciales permanentes del propietario
      credentials.slice(0, 30).forEach((cred) => {
        batch.update(doc(db, 'users', profile.uid, 'credentials', cred.id), {
          balanceSnapshot: newBalance,
          updatedAt: serverTimestamp(),
        });
      });

      batch.set(doc(db, 'users', profile.uid, 'transactions', txId), {
        id: txId,
        userId: profile.uid,
        type: 'RECHARGE',
        direction: 'CREDIT',
        amount: cleanAmount,
        balanceAfter: newBalance,
        title: `Recarga billetera vía ${method} (OnePay)`,
        subtitle: (subtitle || `Ref. OnePay ${safeRef}`).slice(0, 180),
        referenceCode: safeRef,
        paymentMethod: method as TransactionPaymentMethod,
        vehicleId: '',
        vehiclePlate: '',
        tollName: '',
        tollPlaceId: '',
        tollCategory: '',
        status: 'COMPLETED',
        createdAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', profile.uid, 'notifications', notifId), {
        id: notifId,
        userId: profile.uid,
        category: 'WALLET',
        title: 'Recarga acreditada vía OnePay',
        message: `Se acreditaron ${formatCOP(cleanAmount)} vía ${method}. Nuevo saldo: ${formatCOP(newBalance)}.`,
        read: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      troPassEventBus.emit('wallet.recharged', {
        userId: profile.uid,
        amountCop: cleanAmount,
        method,
        newBalance,
        referenceCode: safeRef,
      });

      return { newBalance, referenceCode: safeRef };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async processTollPayment(input: ProcessTollInput): Promise<ProcessTollResult> {
    const {
      vehicle,
      credential,
      allCredentials = [],
      spendingLimit = null,
      recentTransactions = [],
      profile,
      tollName,
      tollPlaceId,
      tollAddress,
      tariffCop,
    } = input;
    if (credential && credential.status === 'SUSPENDED') {
      throw new Error(
        `La credencial virtual ${credential.credentialCode} de ${vehicle.plate} está suspendida. Reactívala antes de pagar un peaje.`
      );
    }
    if (vehicle.status !== 'ACTIVE') {
      throw new Error(`El vehículo ${vehicle.plate} está pausado. Actívalo antes de pasar por el peaje.`);
    }

    const cleanTariff = Math.round(tariffCop);

    // Validación de límites de gasto configurados por vehículo
    let limitAlertMessage: string | null = null;
    if (spendingLimit && spendingLimit.enabled) {
      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

      let dailySpent = 0;
      let monthlySpent = 0;
      for (const tx of recentTransactions) {
        if (tx.direction !== 'DEBIT' || tx.vehicleId !== vehicle.id) continue;
        const tsMs = tx.createdAt?.toMillis?.() ?? 0;
        if (tsMs >= startOfMonth) monthlySpent += tx.amount;
        if (tsMs >= startOfDay) dailySpent += tx.amount;
      }

      const perPassageExceeded =
        spendingLimit.perPassageMaxCop > 0 && cleanTariff > spendingLimit.perPassageMaxCop;
      const dailyExceeded =
        spendingLimit.dailyLimitCop > 0 && dailySpent + cleanTariff > spendingLimit.dailyLimitCop;
      const monthlyExceeded =
        spendingLimit.monthlyLimitCop > 0 && monthlySpent + cleanTariff > spendingLimit.monthlyLimitCop;

      if ((perPassageExceeded || dailyExceeded || monthlyExceeded) && spendingLimit.blockWhenExceeded) {
        const reason = perPassageExceeded
          ? `el tope por peaje (${formatCOP(spendingLimit.perPassageMaxCop)})`
          : dailyExceeded
            ? `el límite diario (${formatCOP(spendingLimit.dailyLimitCop)})`
            : `el límite mensual (${formatCOP(spendingLimit.monthlyLimitCop)})`;

        const alertId = generateId('ntf');
        await setDoc(doc(db, 'users', profile.uid, 'notifications', alertId), {
          id: alertId,
          userId: profile.uid,
          category: 'WALLET',
          title: `Límite de gasto alcanzado · ${vehicle.plate}`,
          message: `Pago en ${tollName} por ${formatCOP(cleanTariff)} bloqueado al superar ${reason}.`.slice(0, 260),
          read: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);

        throw new Error(
          `Límite de gasto excedido para ${vehicle.plate}: este cobro supera ${reason}. Ajusta tus límites en la billetera.`
        );
      }

      if (
        spendingLimit.dailyLimitCop > 0 &&
        ((dailySpent + cleanTariff) / spendingLimit.dailyLimitCop) * 100 >= spendingLimit.alertAtPercent
      ) {
        limitAlertMessage = `${vehicle.plate} alcanzó ${Math.round(((dailySpent + cleanTariff) / spendingLimit.dailyLimitCop) * 100)}% de su límite diario (${formatCOP(spendingLimit.dailyLimitCop)}).`;
      } else if (
        spendingLimit.monthlyLimitCop > 0 &&
        ((monthlySpent + cleanTariff) / spendingLimit.monthlyLimitCop) * 100 >= spendingLimit.alertAtPercent
      ) {
        limitAlertMessage = `${vehicle.plate} alcanzó ${Math.round(((monthlySpent + cleanTariff) / spendingLimit.monthlyLimitCop) * 100)}% de su límite mensual (${formatCOP(spendingLimit.monthlyLimitCop)}).`;
      }
    }

    let workingBalance = profile.walletBalance;
    let autoRecharged = false;
    let autoRechargeAmount = 0;

    if (workingBalance < cleanTariff) {
      if (profile.autoRechargeEnabled) {
        const needed = cleanTariff - workingBalance;
        autoRechargeAmount = Math.max(profile.autoRechargeAmount, Math.ceil(needed / 10000) * 10000);
        const autoAuth = await this.paymentAdapter.authorizeRecharge({
          userId: profile.uid,
          amountCop: autoRechargeAmount,
          method: profile.preferredPaymentMethod,
          idempotencyKey: generateId('auto'),
        });
        if (!autoAuth.approved) {
          throw new Error('Saldo insuficiente y la recarga automática fue rechazada.');
        }
        workingBalance += autoRechargeAmount;
        autoRecharged = true;
      } else {
        if (profile.notifyLowBalance) {
          const insuffId = generateId('ntf');
          await setDoc(doc(db, 'users', profile.uid, 'notifications', insuffId), {
            id: insuffId,
            userId: profile.uid,
            category: 'WALLET',
            title: 'Alerta de saldo insuficiente',
            message: `Saldo disponible (${formatCOP(workingBalance)}) insuficiente para pagar ${tollName} (${formatCOP(cleanTariff)}). Recarga tu billetera o activa recarga automática.`.slice(0, 260),
            read: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
        throw new Error(
          `Saldo insuficiente (${formatCOP(workingBalance)}) para pagar ${formatCOP(cleanTariff)}. Recarga tu billetera o activa la recarga automática.`
        );
      }
    }

    const rfidConfirmedByProvider = Boolean(
      credential
        ? credential.tagProviderStatus === 'CONFIRMED_BY_PROVIDER' && credential.tagReference
        : false
    );
    const alprAuthorizedByProvider = Boolean(
      credential && credential.alprProviderStatus === 'AUTHORIZED_ACTIVE'
    );

    const clearance = await this.tollAdapter.clearTollPassage({
      userId: profile.uid,
      vehicleId: vehicle.id,
      plate: vehicle.plate,
      category: vehicle.category,
      credentialCode: credential?.credentialCode || vehicle.credentialCode,
      rfidTagCode: rfidConfirmedByProvider ? (credential?.tagReference || vehicle.rfidTagCode) : '',
      rfidConfirmedByProvider,
      alprAuthorizedByProvider,
      tollPlaceId,
      tollName,
      tariffCop: cleanTariff,
    });

    const balanceAfterToll = workingBalance - cleanTariff;
    let finalBalance = balanceAfterToll;

    if (!autoRecharged && profile.autoRechargeEnabled && balanceAfterToll < profile.autoRechargeThreshold) {
      autoRechargeAmount = profile.autoRechargeAmount;
      finalBalance = Math.min(VALIDATION_RULES.maxWalletBalance, balanceAfterToll + autoRechargeAmount);
      autoRecharged = true;
    }

    const path = `users/${profile.uid}`;
    const batch = writeBatch(db);

    try {
      batch.update(doc(db, 'users', profile.uid), {
        walletBalance: finalBalance,
        updatedAt: serverTimestamp(),
      });

      const credsToSync = allCredentials.length > 0 ? allCredentials : credential ? [credential] : [];
      credsToSync.slice(0, 30).forEach((cred) => {
        batch.update(doc(db, 'users', profile.uid, 'credentials', cred.id), {
          balanceSnapshot: finalBalance,
          updatedAt: serverTimestamp(),
        });
      });

      const tollTxId = generateId('tx');
      const paymentMethod: TransactionPaymentMethod =
        clearance.laneMode === 'RFID' ? 'WALLET_RFID' : 'WALLET_QR';

      batch.set(doc(db, 'users', profile.uid, 'transactions', tollTxId), {
        id: tollTxId,
        userId: profile.uid,
        type: 'TOLL',
        direction: 'DEBIT',
        amount: cleanTariff,
        balanceAfter: balanceAfterToll,
        title: tollName.slice(0, 120),
        subtitle: `${tollAddress || 'Corredor vial Colombia'} · Cat. ${vehicle.category}`.slice(0, 180),
        referenceCode: clearance.passageReference,
        paymentMethod,
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        tollName: tollName.slice(0, 120),
        tollPlaceId: tollPlaceId.slice(0, 160),
        tollCategory: vehicle.category,
        status: 'COMPLETED',
        createdAt: serverTimestamp(),
      });

      if (profile.notifyTollPayments) {
        const tollNotifId = generateId('ntf');
        batch.set(doc(db, 'users', profile.uid, 'notifications', tollNotifId), {
          id: tollNotifId,
          userId: profile.uid,
          category: 'TOLL',
          title: `Peaje pagado · ${vehicle.plate}`,
          message: `${tollName}: débito de ${formatCOP(cleanTariff)} (${clearance.laneMode === 'RFID' ? 'TAG RFID confirmado' : 'Credencial Virtual QR'}). Saldo: ${formatCOP(finalBalance)}.`.slice(
            0,
            260
          ),
          read: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (autoRecharged && autoRechargeAmount > 0) {
        const autoTxId = generateId('tx');
        const autoRef = generateReference('AUTO');
        batch.set(doc(db, 'users', profile.uid, 'transactions', autoTxId), {
          id: autoTxId,
          userId: profile.uid,
          type: 'AUTO_RECHARGE',
          direction: 'CREDIT',
          amount: autoRechargeAmount,
          balanceAfter: finalBalance,
          title: `Recarga automática (${profile.preferredPaymentMethod})`,
          subtitle: `Ejecutada al cruzar umbral de ${formatCOP(profile.autoRechargeThreshold)}`,
          referenceCode: autoRef,
          paymentMethod: profile.preferredPaymentMethod as TransactionPaymentMethod,
          vehicleId: vehicle.id,
          vehiclePlate: vehicle.plate,
          tollName: '',
          tollPlaceId: '',
          tollCategory: '',
          status: 'COMPLETED',
          createdAt: serverTimestamp(),
        });

        const autoNotifId = generateId('ntf');
        batch.set(doc(db, 'users', profile.uid, 'notifications', autoNotifId), {
          id: autoNotifId,
          userId: profile.uid,
          category: 'WALLET',
          title: 'Recarga automática ejecutada',
          message: `Se recargaron ${formatCOP(autoRechargeAmount)} automáticamente vía ${profile.preferredPaymentMethod}. Saldo actual: ${formatCOP(finalBalance)}.`,
          read: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (profile.notifyLowBalance && finalBalance < profile.autoRechargeThreshold) {
        const lowNotifId = generateId('ntf');
        batch.set(doc(db, 'users', profile.uid, 'notifications', lowNotifId), {
          id: lowNotifId,
          userId: profile.uid,
          category: 'WALLET',
          title: 'Saldo bajo en billetera TroPass',
          message: `Tu saldo actual es ${formatCOP(finalBalance)}. Recarga pronto o activa la recarga automática.`,
          read: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (limitAlertMessage) {
        const limNotifId = generateId('ntf');
        batch.set(doc(db, 'users', profile.uid, 'notifications', limNotifId), {
          id: limNotifId,
          userId: profile.uid,
          category: 'WALLET',
          title: `Alerta de consumo · ${vehicle.plate}`,
          message: limitAlertMessage.slice(0, 260),
          read: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();

      // Registrar en el libro contable partida doble del backend (idempotente)
      void walletBackendClient
        .recordTollDebit({
          amountCop: cleanTariff,
          referenceCode: clearance.passageReference,
          idempotencyKey: `TOLL-${clearance.passageReference}`,
          vehiclePlate: vehicle.plate,
          tollName: tollName.slice(0, 120),
          channel: paymentMethod,
          balanceAfterCop: finalBalance,
        })
        .catch(() => undefined);

      troPassEventBus.emit('toll.paid', {
        userId: profile.uid,
        vehiclePlate: vehicle.plate,
        tollName,
        amountCop: cleanTariff,
        laneMode: clearance.laneMode,
        referenceCode: clearance.passageReference,
      });

      if (autoRecharged) {
        troPassEventBus.emit('wallet.auto_recharged', {
          userId: profile.uid,
          amountCop: autoRechargeAmount,
          newBalance: finalBalance,
        });
      }

      return {
        newBalance: finalBalance,
        autoRecharged,
        autoRechargeAmount,
        referenceCode: clearance.passageReference,
        laneMode: clearance.laneMode,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  async markNotificationRead(uid: string, notificationId: string): Promise<void> {
    const path = `users/${uid}/notifications/${notificationId}`;
    try {
      await updateDoc(doc(db, 'users', uid, 'notifications', notificationId), {
        read: true,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async markAllNotificationsRead(uid: string, unreadIds: string[]): Promise<void> {
    if (unreadIds.length === 0) return;
    const path = `users/${uid}/notifications`;
    try {
      const batch = writeBatch(db);
      unreadIds.slice(0, 50).forEach((id) => {
        batch.update(doc(db, 'users', uid, 'notifications', id), {
          read: true,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async deleteNotification(uid: string, notificationId: string): Promise<void> {
    const path = `users/${uid}/notifications/${notificationId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'notifications', notificationId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export const troPassApi = new TroPassApiClient();
