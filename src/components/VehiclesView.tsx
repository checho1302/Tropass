import React, { useState } from 'react';
import {
  Camera,
  Car,
  Clock,
  Edit3,
  PauseCircle,
  PlayCircle,
  Plus,
  Radio,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useTroPass } from '../context/TroPassContext';
import { troPassApi } from '../services/api/tropassClient';
import { credentialEngine } from '../services/credentials/credentialEngine';
import {
  formatCOP,
  VALIDATION_RULES,
  VEHICLE_CATEGORIES,
  type Vehicle,
  type VehicleCategory,
  type VehicleServiceType,
} from '../types/tropass';
import { ColombianPlate } from './ColombianPlate';
import { getVehicleStudioImage, TroPassDigitalCard } from './TroPassDigitalCard';

const RFID_IMAGE = '/src/assets/images/tropass_rfid_tag_1797990439831.jpg';
const AUTHORIZED_PROVIDERS = [
  'Operador IP/REV Autorizado',
  'Interoperabilidad Colpass',
  'Concesión Vial Regional',
];

type TagActionTab = 'request' | 'link';

interface VehiclesViewProps {
  openCreateInitially?: boolean;
  onCreateHandled?: () => void;
  initialRfidVehicle?: Vehicle | null;
  onRfidHandled?: () => void;
  onOpenCredential: (vehicle: Vehicle) => void;
  onShowToast: (msg: string) => void;
}

export function VehiclesView({
  openCreateInitially,
  onCreateHandled,
  initialRfidVehicle,
  onRfidHandled,
  onOpenCredential,
  onShowToast,
}: VehiclesViewProps) {
  const { user, profile, vehicles, getCredentialByVehicleId } = useTroPass();
  const [showFormModal, setShowFormModal] = useState(Boolean(openCreateInitially));
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [lifecycleModalVehicleId, setLifecycleModalVehicleId] = useState<string | null>(
    initialRfidVehicle?.id || null
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Vehicle form state
  const [plate, setPlate] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [color, setColor] = useState('Gris Titanio');
  const [serviceType, setServiceType] = useState<VehicleServiceType>('PARTICULAR');
  const [category, setCategory] = useState<VehicleCategory>('I');
  const [initialTagRef, setInitialTagRef] = useState('');
  const [initialAlprOptIn, setInitialAlprOptIn] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Credential & TAG lifecycle modal state
  const [tagTab, setTagTab] = useState<TagActionTab>('request');
  const [preferredProvider, setPreferredProvider] = useState(AUTHORIZED_PROVIDERS[0]);
  const [deliveryCity, setDeliveryCity] = useState(profile?.city || 'Bogotá D.C.');
  const [tagReferenceInput, setTagReferenceInput] = useState(initialRfidVehicle?.rfidTagCode || '');
  const [suspensionReasonInput, setSuspensionReasonInput] = useState('');
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);
  const [rfidImgFailed, setRfidImgFailed] = useState(false);

  const lifecycleVehicle = lifecycleModalVehicleId
    ? vehicles.find((v) => v.id === lifecycleModalVehicleId) || null
    : null;
  const lifecycleCredential = lifecycleVehicle
    ? getCredentialByVehicleId(lifecycleVehicle.id)
    : undefined;

  React.useEffect(() => {
    if (openCreateInitially) {
      openCreateModal();
      onCreateHandled?.();
    }
  }, [openCreateInitially, onCreateHandled]);

  React.useEffect(() => {
    if (initialRfidVehicle) {
      openLifecycleModal(initialRfidVehicle);
      onRfidHandled?.();
    }
  }, [initialRfidVehicle, onRfidHandled]);

  const openCreateModal = () => {
    setEditingVehicle(null);
    setPlate('');
    setBrand('');
    setModel('');
    setYear(String(new Date().getFullYear()));
    setColor('Gris Titanio');
    setServiceType('PARTICULAR');
    setCategory('I');
    setInitialTagRef('');
    setInitialAlprOptIn(true);
    setFormError(null);
    setShowFormModal(true);
  };

  const openEditModal = (v: Vehicle) => {
    setEditingVehicle(v);
    setPlate(v.plate);
    setBrand(v.brand);
    setModel(v.model);
    setYear(String(v.year));
    setColor(v.color);
    setServiceType(v.serviceType);
    setCategory(v.category);
    setInitialTagRef(v.rfidTagCode);
    setFormError(null);
    setShowFormModal(true);
  };

  const openLifecycleModal = (v: Vehicle) => {
    const cred = getCredentialByVehicleId(v.id);
    setLifecycleModalVehicleId(v.id);
    setTagReferenceInput(cred?.tagReference || v.rfidTagCode || '');
    setPreferredProvider(cred?.tagProviderName || AUTHORIZED_PROVIDERS[0]);
    setDeliveryCity(profile?.city || 'Bogotá D.C.');
    setSuspensionReasonInput('');
    setTagTab(cred?.tagReference ? 'link' : 'request');
    setLifecycleError(null);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFormError(null);

    const normalizedPlate = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!VALIDATION_RULES.platePattern.test(normalizedPlate)) {
      setFormError('Placa colombiana inválida. Ejemplo válido: ABC123 (auto) o ABC12D (moto).');
      return;
    }

    const parsedYear = Number(year);
    if (Number.isNaN(parsedYear) || parsedYear < 1970 || parsedYear > 2030) {
      setFormError('Ingresa un año de modelo válido entre 1970 y 2030.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingVehicle) {
        const linkedCred = getCredentialByVehicleId(editingVehicle.id);
        await troPassApi.updateVehicleDetails(
          user.uid,
          editingVehicle.id,
          {
            plate: normalizedPlate,
            brand,
            model,
            year: parsedYear,
            color,
            serviceType,
            category,
          },
          linkedCred?.id
        );
        onShowToast(`Vehículo ${normalizedPlate} y credencial sincronizados.`);
      } else {
        await troPassApi.registerVehicle(user.uid, {
          plate: normalizedPlate,
          brand,
          model,
          year: parsedYear,
          color,
          serviceType,
          category,
          rfidTagCode: initialTagRef,
          tagProviderName: initialTagRef ? AUTHORIZED_PROVIDERS[0] : '',
          alprOptIn: initialAlprOptIn,
          walletBalance: profile?.walletBalance ?? 0,
        });
        onShowToast(
          initialTagRef
            ? `Credencial permanente emitida para ${normalizedPlate}. TAG pendiente de confirmación.`
            : `Credencial virtual permanente emitida para ${normalizedPlate}.`
        );
      }
      setShowFormModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar el vehículo.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleIssueLegacyCredential = async (v: Vehicle) => {
    if (!user) return;
    setSubmitting(true);
    try {
      await credentialEngine.issueCredentialForExistingVehicle(
        user.uid,
        v,
        profile?.walletBalance ?? 0
      );
      onShowToast(`Credencial virtual permanente emitida para ${v.plate}.`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'No se pudo emitir la credencial.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestPhysicalTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !lifecycleVehicle || !lifecycleCredential) return;
    setLifecycleError(null);
    setSubmitting(true);
    try {
      const receipt = await credentialEngine.requestPhysicalTag(
        user.uid,
        lifecycleCredential,
        lifecycleVehicle,
        { preferredProvider, deliveryCity }
      );
      onShowToast(`Solicitud ${receipt.requestId} registrada. Pendiente confirmación oficial del proveedor.`);
    } catch (err) {
      setLifecycleError(err instanceof Error ? err.message : 'No se pudo registrar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitTagReference = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !lifecycleVehicle || !lifecycleCredential) return;
    setLifecycleError(null);
    setSubmitting(true);
    try {
      const receipt = await credentialEngine.submitPhysicalTagReference(
        user.uid,
        lifecycleCredential,
        lifecycleVehicle,
        tagReferenceInput,
        preferredProvider
      );
      onShowToast(`Referencia ${receipt.tagReference} enviada a validación del proveedor autorizado.`);
    } catch (err) {
      setLifecycleError(err instanceof Error ? err.message : 'No se pudo registrar la referencia del TAG.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTagSecurityAction = async (mode: 'UNLINK' | 'SUSPEND_TAG') => {
    if (!user || !lifecycleVehicle || !lifecycleCredential) return;
    setLifecycleError(null);
    setSubmitting(true);
    try {
      await credentialEngine.clearOrSuspendTagReference(
        user.uid,
        lifecycleCredential,
        lifecycleVehicle,
        mode
      );
      if (mode === 'UNLINK') setTagReferenceInput('');
      onShowToast(
        mode === 'UNLINK'
          ? `Referencia de TAG retirada de ${lifecycleVehicle.plate}.`
          : `TAG físico de ${lifecycleVehicle.plate} marcado como suspendido.`
      );
    } catch (err) {
      setLifecycleError(err instanceof Error ? err.message : 'No se pudo actualizar el TAG.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleServiceLifecycleToggle = async (v: Vehicle, customReason?: string) => {
    if (!user) return;
    const cred = getCredentialByVehicleId(v.id);
    setLifecycleError(null);
    setSubmitting(true);
    try {
      if (cred) {
        if (cred.status === 'ACTIVE') {
          await credentialEngine.suspendCredentialService(user.uid, cred, v, customReason);
          onShowToast(`Servicio suspendido para ${v.plate}.`);
        } else {
          await credentialEngine.reactivateCredentialService(user.uid, cred, v);
          onShowToast(`Servicio reactivado para ${v.plate}.`);
        }
      } else {
        const nextStatus = v.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
        await troPassApi.toggleVehicleSettings(user.uid, v.id, {
          autoPayEnabled: v.autoPayEnabled,
          status: nextStatus,
        });
        onShowToast(
          nextStatus === 'ACTIVE' ? `Vehículo ${v.plate} reactivado.` : `Vehículo ${v.plate} pausado.`
        );
      }
      setSuspensionReasonInput('');
    } catch (err) {
      setLifecycleError(err instanceof Error ? err.message : 'No se pudo actualizar el estado del servicio.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleAlprReadiness = async () => {
    if (!user || !lifecycleCredential) return;
    setLifecycleError(null);
    setSubmitting(true);
    try {
      const nextOptIn = !lifecycleCredential.alprOptIn;
      await credentialEngine.setAlprReadiness(user.uid, lifecycleCredential, nextOptIn);
      onShowToast(
        nextOptIn
          ? `Reconocimiento óptico de placas (ALPR) preparado para ${lifecycleCredential.plate}.`
          : `Preparación ALPR desactivada para ${lifecycleCredential.plate}.`
      );
    } catch (err) {
      setLifecycleError(err instanceof Error ? err.message : 'No se pudo actualizar ALPR.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleAutoPay = async (v: Vehicle) => {
    if (!user) return;
    await troPassApi.toggleVehicleSettings(user.uid, v.id, {
      autoPayEnabled: !v.autoPayEnabled,
      status: v.status,
    });
    onShowToast(
      !v.autoPayEnabled
        ? `Pago automático activado para ${v.plate}.`
        : `Pago automático desactivado para ${v.plate}.`
    );
  };

  const handleDeleteVehicle = async (vehicleId: string, vehiclePlate: string) => {
    if (!user) return;
    const cred = getCredentialByVehicleId(vehicleId);
    await troPassApi.deleteVehicle(user.uid, vehicleId, cred);
    setConfirmDeleteId(null);
    onShowToast(
      cred
        ? `Vehículo ${vehiclePlate} retirado. Su credencial permanente quedó suspendida para auditoría.`
        : `Vehículo ${vehiclePlate} eliminado de tu cuenta.`
    );
  };

  return (
    <div className="space-y-8 animate-tropass-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-[#8E939E]">
            Motor de credenciales virtuales · TAG físico autorizado · Arquitectura ALPR
          </p>
          <h1 className="font-display text-3xl sm:text-[34px] font-bold text-white leading-tight mt-1">
            Mis Vehículos
          </h1>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[46px] px-5 py-2.5 rounded-2xl bg-[#B8F22C] text-[#111214] text-[13px] font-bold hover:bg-[#C6FA43] active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Registrar vehículo
        </button>
      </div>

      {vehicles.length === 0 ? (
        <div className="rounded-[28px] surface-card p-12 text-center">
          <div className="w-14 h-14 rounded-2xl bg-[#24272D] text-[#B8F22C] flex items-center justify-center mx-auto mb-5">
            <Car className="w-7 h-7 stroke-[1.7]" />
          </div>
          <h2 className="font-display text-xl font-bold text-white">
            Emite tu primera credencial TroPass
          </h2>
          <p className="text-sm text-[#8E939E] max-w-md mx-auto mt-2 leading-relaxed">
            Registra tu placa colombiana, marca, modelo y categoría INVIAS para generar una
            credencial virtual permanente, solicitar TAG físico o prepararla para lectura óptica ALPR.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-7 min-h-[48px] px-6 py-3 rounded-2xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] active:scale-[0.98] transition-all inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Registrar vehículo
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-7">
          {vehicles.map((v) => {
            const cred = getCredentialByVehicleId(v.id);
            const isSuspended = cred?.status === 'SUSPENDED' || v.status === 'PAUSED';
            return (
              <div key={v.id} className="space-y-3">
                <TroPassDigitalCard
                  vehicle={v}
                  credential={cred}
                  walletBalance={profile?.walletBalance ?? 0}
                  autoPayEnabled={profile?.autoPayEnabled ?? true}
                  variant="compact"
                  onOpenCredential={onOpenCredential}
                  onManageRfid={openLifecycleModal}
                />

                {!cred && (
                  <div className="px-4 py-3 rounded-2xl bg-[#1A1C20] border border-white/[0.08] flex items-center justify-between gap-3">
                    <p className="text-xs text-[#A0A4AD]">
                      Emite la credencial permanente en el motor para gestionar TAG y ALPR.
                    </p>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleIssueLegacyCredential(v)}
                      className="min-h-[36px] px-3.5 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Emitir credencial
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-1.5 text-xs text-[#A0A4AD]">
                    <button
                      type="button"
                      onClick={() => handleToggleAutoPay(v)}
                      className="min-h-[38px] px-3 rounded-xl hover:bg-white/[0.06] hover:text-white font-medium transition-colors cursor-pointer"
                    >
                      {v.autoPayEnabled ? 'Desactivar auto-pago' : 'Activar auto-pago'}
                    </button>
                    <span aria-hidden="true" className="text-white/20">·</span>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleServiceLifecycleToggle(v)}
                      className="min-h-[38px] px-3 rounded-xl hover:bg-white/[0.06] hover:text-white font-medium transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {!isSuspended ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" /> Suspender
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5 text-[#B8F22C]" /> Reactivar
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(v)}
                      aria-label={`Editar ${v.plate}`}
                      className="min-h-[38px] px-3 rounded-xl text-xs font-medium text-[#A0A4AD] hover:bg-white/[0.06] hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar
                    </button>

                    {confirmDeleteId === v.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteVehicle(v.id, v.plate)}
                          className="min-h-[36px] px-3 rounded-xl bg-[#F05252] text-white text-xs font-semibold hover:bg-[#DC2626] cursor-pointer"
                        >
                          Retirar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-2.5 rounded-xl text-xs text-[#A0A4AD] hover:bg-white/[0.06] cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(v.id)}
                        aria-label={`Retirar ${v.plate}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#707580] hover:bg-[#2A181A] hover:text-[#FCA5A5] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Register / Edit Vehicle */}
      {showFormModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-tropass-fade"
          role="dialog"
          aria-modal="true"
          aria-label={editingVehicle ? 'Editar vehículo' : 'Registrar nuevo vehículo'}
        >
          <div className="w-full sm:max-w-lg bg-[#1A1C20] border border-white/[0.08] text-white rounded-t-[28px] sm:rounded-[28px] shadow-2xl max-h-[92vh] overflow-y-auto animate-tropass-sheet">
            <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mt-3 sm:hidden" />
            <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-white/[0.07]">
              <h2 className="font-display text-lg font-bold text-white">
                {editingVehicle ? `Editar ${editingVehicle.plate}` : 'Registrar vehículo'}
              </h2>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                aria-label="Cerrar formulario"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#A0A4AD] hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveVehicle} className="p-6 space-y-5">
              <div className="rounded-2xl bg-[#B8F22C] text-[#111214] p-4 flex items-center justify-between gap-4">
                <div className="w-28 h-16 rounded-xl overflow-hidden bg-white shrink-0">
                  <img
                    src={getVehicleStudioImage(category)}
                    alt={`Vista previa ${VEHICLE_CATEGORIES[category].label}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-[#111214] truncate">
                    {brand || 'Marca'} {model || 'Modelo'}
                  </p>
                  <p className="text-[11px] font-medium text-[#111214]/70 mt-0.5">
                    {VEHICLE_CATEGORIES[category].shortLabel}
                  </p>
                </div>
                <ColombianPlate plate={plate || 'ABC123'} serviceType={serviceType} size="sm" />
              </div>

              {formError && (
                <div role="alert" className="p-3.5 rounded-xl bg-[#2A181A] border border-[#F05252]/35 text-xs text-[#FCA5A5]">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="veh-plate" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                    Placa colombiana
                  </label>
                  <input
                    id="veh-plate"
                    type="text"
                    required
                    maxLength={6}
                    value={plate}
                    onChange={(e) => setPlate(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                    placeholder="KLM482"
                    className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input font-mono uppercase tracking-widest text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="veh-service" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                    Tipo de servicio
                  </label>
                  <select
                    id="veh-service"
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value as VehicleServiceType)}
                    className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input text-sm"
                  >
                    <option value="PARTICULAR">Particular (Placa amarilla)</option>
                    <option value="PUBLICO">Servicio Público (Placa blanca)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="veh-brand" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                    Marca
                  </label>
                  <input
                    id="veh-brand"
                    type="text"
                    required
                    maxLength={50}
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="Mazda, Toyota, Renault..."
                    className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="veh-model" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                    Modelo / Línea
                  </label>
                  <input
                    id="veh-model"
                    type="text"
                    required
                    maxLength={60}
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="CX-30, Corolla Cross..."
                    className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="veh-year" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                    Año
                  </label>
                  <input
                    id="veh-year"
                    type="number"
                    required
                    min={1970}
                    max={2030}
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input font-mono text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="veh-color" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                    Color
                  </label>
                  <input
                    id="veh-color"
                    type="text"
                    required
                    maxLength={30}
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    placeholder="Gris Titanio"
                    className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="veh-category" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                  Categoría vehicular (INVIAS / ANI)
                </label>
                <select
                  id="veh-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as VehicleCategory)}
                  className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input text-sm"
                >
                  {Object.values(VEHICLE_CATEGORIES).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.shortLabel} (Ref. {formatCOP(c.referenceTariffCop)})
                    </option>
                  ))}
                </select>
                <p className="text-xs text-[#8E939E] mt-1.5">
                  {VEHICLE_CATEGORIES[category].description}
                </p>
              </div>

              {!editingVehicle && (
                <div className="space-y-4 pt-2 border-t border-white/[0.07]">
                  <div>
                    <label htmlFor="veh-rfid" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                      Referencia de TAG físico existente (opcional)
                    </label>
                    <input
                      id="veh-rfid"
                      type="text"
                      maxLength={32}
                      value={initialTagRef}
                      onChange={(e) => setInitialTagRef(e.target.value.toUpperCase())}
                      placeholder="Ej. TAG-COL-849201"
                      className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input font-mono text-sm"
                    />
                    <p className="text-[11px] text-[#8E939E] mt-1.5">
                      Si registras una referencia, quedará en estado pendiente hasta recibir confirmación del proveedor autorizado.
                    </p>
                  </div>

                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={initialAlprOptIn}
                      onChange={(e) => setInitialAlprOptIn(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#B8F22C] rounded cursor-pointer shrink-0"
                    />
                    <span className="text-xs text-[#D1D5DB] leading-snug">
                      Preparar credencial para futuro reconocimiento óptico autorizado de placas (ALPR), sin depender solo de RFID.
                    </span>
                  </label>
                </div>
              )}

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="flex-1 min-h-[48px] px-4 py-3 rounded-xl bg-[#24272D] text-sm font-semibold text-white hover:bg-[#2C3038] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 min-h-[48px] px-4 py-3 rounded-xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] disabled:opacity-60 cursor-pointer"
                >
                  {submitting
                    ? 'Guardando...'
                    : editingVehicle
                      ? 'Guardar cambios'
                      : 'Emitir credencial'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Credential Engine — Physical TAG Request / Reference Verification / ALPR / Service Lifecycle */}
      {lifecycleVehicle && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-tropass-fade"
          role="dialog"
          aria-modal="true"
          aria-label={`Gestionar credencial y TAG para ${lifecycleVehicle.plate}`}
        >
          <div className="w-full sm:max-w-md bg-[#1A1C20] border border-white/[0.08] text-white rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto animate-tropass-sheet">
            <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mt-3 sm:hidden" />
            <div className="flex items-center justify-between px-6 pt-5 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-white">TAG Físico y Canales</h2>
                <p className="text-xs text-[#8E939E] mt-0.5">
                  Placa {lifecycleVehicle.plate} ·{' '}
                  {lifecycleCredential?.credentialCode || lifecycleVehicle.credentialCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLifecycleModalVehicleId(null)}
                aria-label="Cerrar gestión de TAG y canales"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#A0A4AD] hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-6 pb-6 space-y-5">
              <div className="relative h-36 rounded-2xl overflow-hidden bg-[#111214]">
                {!rfidImgFailed ? (
                  <img
                    src={RFID_IMAGE}
                    alt="Dispositivo adhesivo TAG RFID autorizado para parabrisas"
                    referrerPolicy="no-referrer"
                    onError={() => setRfidImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Radio className="w-10 h-10 text-[#B8F22C]" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent flex items-end p-4">
                  <p className="text-xs text-white/95 leading-snug">
                    La emisión oficial y activación real de un TAG RFID requieren confirmación del proveedor autorizado.
                  </p>
                </div>
              </div>

              {lifecycleError && (
                <div role="alert" className="p-3.5 rounded-xl bg-[#2A181A] border border-[#F05252]/35 text-xs text-[#FCA5A5]">
                  {lifecycleError}
                </div>
              )}

              {!lifecycleCredential ? (
                <div className="rounded-2xl bg-[#24272D] p-4 space-y-3">
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">
                    Primero materializa la credencial virtual permanente de {lifecycleVehicle.plate} en el motor TroPass.
                  </p>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleIssueLegacyCredential(lifecycleVehicle)}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    {submitting ? 'Emitiendo...' : 'Emitir credencial en motor'}
                  </button>
                </div>
              ) : (
                <>
                  {/* Current Honest Provider Status Summary */}
                  <div className="rounded-2xl bg-[#24272D] p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#A0A4AD]">Estado actual del TAG</span>
                      <span className="text-xs font-semibold text-white inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#B8F22C]" />
                        {lifecycleCredential.tagProviderStatus === 'CONFIRMED_BY_PROVIDER'
                          ? 'Confirmado por proveedor'
                          : lifecycleCredential.tagProviderStatus === 'PENDING_PROVIDER_CONFIRMATION'
                            ? 'Pendiente confirmación'
                            : lifecycleCredential.tagProviderStatus === 'REQUESTED'
                              ? 'Solicitud registrada'
                              : lifecycleCredential.tagProviderStatus === 'SUSPENDED'
                                ? 'TAG suspendido'
                                : 'No solicitado'}
                      </span>
                    </div>
                    {lifecycleCredential.tagRequestId && (
                      <p className="font-mono text-[11px] text-[#A0A4AD]">
                        Radicado: {lifecycleCredential.tagRequestId}
                      </p>
                    )}
                    {lifecycleCredential.tagReference && (
                      <p className="font-mono text-[11px] text-white">
                        Referencia: {lifecycleCredential.tagReference}
                      </p>
                    )}
                    {lifecycleCredential.tagProviderName && (
                      <p className="text-[11px] text-[#A0A4AD]">
                        Proveedor: {lifecycleCredential.tagProviderName}
                      </p>
                    )}
                  </div>

                  {/* Segmented Action Tabs */}
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#141619]">
                    <button
                      type="button"
                      onClick={() => setTagTab('request')}
                      className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        tagTab === 'request'
                          ? 'bg-[#B8F22C] text-[#111214]'
                          : 'text-[#A0A4AD] hover:text-white'
                      }`}
                    >
                      Solicitar TAG físico
                    </button>
                    <button
                      type="button"
                      onClick={() => setTagTab('link')}
                      className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        tagTab === 'link'
                          ? 'bg-[#B8F22C] text-[#111214]'
                          : 'text-[#A0A4AD] hover:text-white'
                      }`}
                    >
                      Vincular referencia
                    </button>
                  </div>

                  {tagTab === 'request' ? (
                    <form onSubmit={handleRequestPhysicalTag} className="space-y-4">
                      <div>
                        <label htmlFor="tag-provider" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                          Proveedor autorizado IP/REV
                        </label>
                        <select
                          id="tag-provider"
                          value={preferredProvider}
                          onChange={(e) => setPreferredProvider(e.target.value)}
                          className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input text-sm"
                        >
                          {AUTHORIZED_PROVIDERS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor="tag-city" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                          Ciudad de entrega o punto de instalación
                        </label>
                        <input
                          id="tag-city"
                          type="text"
                          required
                          maxLength={60}
                          value={deliveryCity}
                          onChange={(e) => setDeliveryCity(e.target.value)}
                          placeholder="Bogotá D.C., Medellín, Cali..."
                          className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input text-sm"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={submitting || lifecycleCredential.status === 'SUSPENDED'}
                        className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] disabled:opacity-55 inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        {submitting ? 'Registrando solicitud...' : 'Registrar solicitud de TAG'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleSubmitTagReference} className="space-y-4">
                      <div>
                        <label htmlFor="tag-ref-input" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                          Referencia del TAG físico autorizado
                        </label>
                        <input
                          id="tag-ref-input"
                          type="text"
                          required
                          maxLength={32}
                          value={tagReferenceInput}
                          onChange={(e) => setTagReferenceInput(e.target.value.toUpperCase())}
                          placeholder="Ej. TAG-COL-904218"
                          className="w-full min-h-[48px] px-4 rounded-xl tropass-input font-mono text-sm tracking-wider"
                        />
                        <p className="text-[11px] text-[#8E939E] mt-1.5">
                          Ingresa el serial impreso en el TAG entregado por tu operador. Quedará en validación hasta confirmación oficial.
                        </p>
                      </div>

                      <div>
                        <label htmlFor="tag-link-provider" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                          Emisor / Operador del TAG
                        </label>
                        <select
                          id="tag-link-provider"
                          value={preferredProvider}
                          onChange={(e) => setPreferredProvider(e.target.value)}
                          className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input text-sm"
                        >
                          {AUTHORIZED_PROVIDERS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting || lifecycleCredential.status === 'SUSPENDED'}
                        className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] disabled:opacity-55 inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        {submitting ? 'Enviando referencia...' : 'Registrar para validación'}
                      </button>
                    </form>
                  )}

                  {/* Tag Security Controls */}
                  {lifecycleCredential.tagProviderStatus !== 'NOT_REQUESTED' && (
                    <div className="pt-4 border-t border-white/[0.07] grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={submitting || lifecycleCredential.tagProviderStatus === 'SUSPENDED'}
                        onClick={() => handleTagSecurityAction('SUSPEND_TAG')}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-[#F5B73B]/35 bg-[#272215] text-[#FCD98B] text-xs font-semibold hover:bg-[#312A19] disabled:opacity-45 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ShieldAlert className="w-4 h-4" />
                        Suspender TAG
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleTagSecurityAction('UNLINK')}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-[#24272D] text-white text-xs font-semibold hover:bg-[#2C3038] cursor-pointer"
                      >
                        Retirar referencia
                      </button>
                    </div>
                  )}

                  {/* Optical Plate Recognition (ALPR) Future Architecture Readiness */}
                  <div className="pt-4 border-t border-white/[0.07] flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Camera className="w-4 h-4 text-[#B8F22C] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white">
                          Reconocimiento óptico de placas (ALPR)
                        </p>
                        <p className="text-[11px] text-[#8E939E] mt-0.5 leading-snug">
                          {lifecycleCredential.alprOptIn
                            ? 'Preparado para integración con pórticos autorizados (sin activar en vía).'
                            : 'Habilita tu placa para futuras tecnologías autorizadas sin depender de RFID.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleToggleAlprReadiness}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                        lifecycleCredential.alprOptIn
                          ? 'bg-[#B8F22C] text-[#111214] hover:bg-[#C6FA43]'
                          : 'bg-[#24272D] text-white hover:bg-[#2C3038]'
                      }`}
                    >
                      {lifecycleCredential.alprOptIn ? 'Preparado' : 'Preparar'}
                    </button>
                  </div>

                  {/* Credential Service Suspension / Reactivation */}
                  <div className="pt-4 border-t border-white/[0.07] space-y-3">
                    <p className="text-xs font-semibold text-white">Ciclo de vida del servicio</p>
                    {lifecycleCredential.status === 'ACTIVE' && (
                      <input
                        type="text"
                        maxLength={160}
                        value={suspensionReasonInput}
                        onChange={(e) => setSuspensionReasonInput(e.target.value)}
                        placeholder="Motivo opcional (ej. viaje fuera del país, venta de vehículo)"
                        className="w-full min-h-[42px] px-3.5 rounded-xl tropass-input text-xs"
                      />
                    )}
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() =>
                        handleServiceLifecycleToggle(lifecycleVehicle, suspensionReasonInput)
                      }
                      className={`w-full min-h-[44px] px-4 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${
                        lifecycleCredential.status === 'ACTIVE'
                          ? 'border-[#F5B73B]/35 bg-[#272215] text-[#FCD98B] hover:bg-[#312A19]'
                          : 'border-[#B8F22C]/35 bg-[#B8F22C]/10 text-[#B8F22C] hover:bg-[#B8F22C]/15'
                      }`}
                    >
                      {lifecycleCredential.status === 'ACTIVE' ? (
                        <>
                          <PauseCircle className="w-4 h-4" />
                          Suspender servicio TroPass
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-4 h-4" />
                          Reactivar servicio TroPass
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
