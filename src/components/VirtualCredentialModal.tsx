import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowUpRight,
  Camera,
  Check,
  Copy,
  PauseCircle,
  PlayCircle,
  Radio,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { credentialEngine } from '../services/credentials/credentialEngine';
import {
  formatCOP,
  formatDateCO,
  VEHICLE_CATEGORIES,
  type Vehicle,
  type VirtualCredential,
} from '../types/tropass';
import { ColombianPlate } from './ColombianPlate';
import { getVehicleStudioImage } from './TroPassDigitalCard';

interface VirtualCredentialModalProps {
  vehicle: Vehicle;
  credential?: VirtualCredential | null;
  ownerUid: string;
  ownerName: string;
  walletBalance: number;
  onClose: () => void;
  onOpenRfid: (vehicle: Vehicle) => void;
  onGoToMap: (vehicle: Vehicle) => void;
  onShowToast: (msg: string) => void;
}

export function VirtualCredentialModal({
  vehicle,
  credential,
  ownerUid,
  ownerName,
  walletBalance,
  onClose,
  onOpenRfid,
  onGoToMap,
  onShowToast,
}: VirtualCredentialModalProps) {
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const categoryMeta = VEHICLE_CATEGORIES[vehicle.category];
  const isSuspended = credential?.status === 'SUSPENDED' || vehicle.status === 'PAUSED';
  const effectiveCode = credential?.credentialCode || vehicle.credentialCode;
  const channels = credential ? credentialEngine.getEffectiveIdentificationChannels(credential) : [];

  const qrPayload = JSON.stringify({
    issuer: 'TroPass-CO',
    credentialId: credential?.id || null,
    credentialCode: effectiveCode,
    plate: vehicle.plate,
    category: vehicle.category,
    status: isSuspended ? 'SUSPENDED' : 'ACTIVE',
    tagReference:
      credential?.tagProviderStatus === 'CONFIRMED_BY_PROVIDER' ? credential.tagReference : null,
    identificationMode: credential?.identificationMode || 'QR_ONLY',
  });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(effectiveCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleIssueLegacyCredential = async () => {
    setActionError(null);
    setBusyAction('issue');
    try {
      await credentialEngine.issueCredentialForExistingVehicle(ownerUid, vehicle, walletBalance);
      onShowToast(
        `Credencial ${vehicle.credentialCode} registrada permanentemente en el motor TroPass.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'No se pudo emitir la credencial.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleServiceLifecycle = async () => {
    if (!credential) return;
    setActionError(null);
    setBusyAction('lifecycle');
    try {
      if (credential.status === 'ACTIVE') {
        await credentialEngine.suspendCredentialService(
          ownerUid,
          credential,
          vehicle,
          'Suspensión preventiva desde credencial virtual'
        );
        onShowToast(`Servicio suspendido para ${vehicle.plate}.`);
      } else {
        await credentialEngine.reactivateCredentialService(ownerUid, credential, vehicle);
        onShowToast(`Servicio reactivado para ${vehicle.plate}.`);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No se pudo actualizar el estado del servicio.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleAlpr = async () => {
    if (!credential) return;
    setActionError(null);
    setBusyAction('alpr');
    try {
      const nextOptIn = !credential.alprOptIn;
      await credentialEngine.setAlprReadiness(ownerUid, credential, nextOptIn);
      onShowToast(
        nextOptIn
          ? `Placa ${vehicle.plate} preparada para futuro reconocimiento óptico autorizado (ALPR).`
          : `Preparación ALPR desactivada para ${vehicle.plate}.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No se pudo actualizar la preparación ALPR.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const tagSummaryLabel = (() => {
    if (!credential) return vehicle.rfidTagCode || 'Sin solicitar';
    switch (credential.tagProviderStatus) {
      case 'CONFIRMED_BY_PROVIDER':
        return `${credential.tagReference} · Confirmado`;
      case 'PENDING_PROVIDER_CONFIRMATION':
        return `${credential.tagReference} · Pendiente proveedor`;
      case 'REQUESTED':
        return `${credential.tagRequestId || 'Solicitado'} · En trámite`;
      case 'SUSPENDED':
        return `${credential.tagReference || 'TAG'} · Suspendido`;
      default:
        return 'No solicitado';
    }
  })();

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-tropass-fade"
      role="dialog"
      aria-modal="true"
      aria-label={`Credencial virtual TroPass ${vehicle.plate}`}
    >
      <div className="w-full sm:max-w-md bg-[#1A1C20] border border-white/[0.08] text-white rounded-t-[28px] sm:rounded-[28px] overflow-hidden shadow-2xl max-h-[92vh] overflow-y-auto animate-tropass-sheet">
        <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="flex items-center justify-between px-6 pt-5 pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Credencial Virtual TroPass</h2>
            <p className="text-xs text-[#8E939E] mt-0.5">Registro permanente · Motor multicanal</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar credencial"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#A0A4AD] hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 pb-6 space-y-5">
          {actionError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-[#2A181A] border border-[#F05252]/35 text-xs text-[#FCA5A5]"
            >
              {actionError}
            </div>
          )}

          {/* Protagonist Lime Pass with High-Contrast QR */}
          <div className="rounded-[24px] bg-[#B8F22C] text-[#111214] p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-14 h-10 rounded-xl overflow-hidden bg-white shrink-0">
                  <img
                    src={getVehicleStudioImage(vehicle.category)}
                    alt={`${vehicle.brand} ${vehicle.model}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-[#111214] truncate">
                    {vehicle.brand} {vehicle.model}
                  </p>
                  <p className="text-[11px] font-medium text-[#111214]/70">
                    {categoryMeta.label} · {isSuspended ? 'Suspendida' : 'Activa'}
                  </p>
                </div>
              </div>
              <ColombianPlate plate={vehicle.plate} serviceType={vehicle.serviceType} size="sm" />
            </div>

            {/* Scannable QR Stage */}
            <div className="my-5 flex flex-col items-center">
              <div
                className={`bg-white p-4 rounded-2xl shadow-sm transition-opacity ${
                  isSuspended ? 'opacity-45' : ''
                }`}
              >
                <QRCodeSVG
                  value={qrPayload}
                  size={164}
                  level="M"
                  fgColor="#111214"
                  bgColor="#FFFFFF"
                />
              </div>
              <div className="mt-3 flex items-center gap-1.5">
                <span className="font-mono text-xs font-bold text-[#111214] tracking-wider">
                  {effectiveCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="p-1.5 rounded-lg text-[#111214]/70 hover:text-[#111214] hover:bg-[#111214]/10 transition-colors cursor-pointer"
                  aria-label="Copiar identificador de credencial"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
              {credential && (
                <p className="font-mono text-[10px] text-[#111214]/60 mt-0.5">
                  ID motor: {credential.id}
                </p>
              )}
            </div>

            {/* Complete Credential Metadata Grid */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 pt-4 border-t border-[#111214]/18 text-xs">
              <div>
                <p className="text-[#111214]/65 font-medium">Saldo disponible</p>
                <p className="font-mono tabular-nums text-sm font-bold text-[#111214] mt-0.5">
                  {formatCOP(walletBalance)}
                </p>
              </div>
              <div>
                <p className="text-[#111214]/65 font-medium">Fecha de creación</p>
                <p className="text-[#111214] font-semibold mt-0.5 truncate">
                  {formatDateCO(credential?.createdAt || vehicle.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-[#111214]/65 font-medium">Titular</p>
                <p className="text-[#111214] font-semibold mt-0.5 truncate">{ownerName}</p>
              </div>
              <div>
                <p className="text-[#111214]/65 font-medium">Estado de servicio</p>
                <p className="font-bold text-[#111214] mt-0.5">
                  {isSuspended ? 'Suspendida' : 'Activa'}
                </p>
              </div>
              <div className="col-span-2 pt-2 border-t border-[#111214]/15">
                <p className="text-[#111214]/65 font-medium">Referencia TAG físico autorizado</p>
                <p className="font-mono text-xs font-bold text-[#111214] mt-0.5 truncate">
                  {tagSummaryLabel}
                </p>
              </div>
            </div>
          </div>

          {/* Multi-Channel Architecture Panel */}
          {!credential ? (
            <div className="rounded-2xl bg-[#24272D] p-4 space-y-3">
              <p className="text-xs text-[#D1D5DB] leading-relaxed">
                Este vehículo fue registrado antes de activar el motor permanente de credenciales.
                Emite su registro permanente para gestionar TAG físico, suspensión y preparación ALPR.
              </p>
              <button
                type="button"
                disabled={busyAction === 'issue'}
                onClick={handleIssueLegacyCredential}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                {busyAction === 'issue' ? 'Emitiendo credencial...' : 'Emitir credencial en motor'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs font-semibold text-white">
                Canales de identificación vehicular
              </p>
              <div className="rounded-2xl bg-[#24272D] divide-y divide-white/[0.06]">
                {channels.map((ch) => (
                  <div
                    key={ch.channel}
                    className="px-4 py-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">{ch.label}</p>
                      <p className="text-[11px] text-[#8E939E] mt-0.5 leading-relaxed">
                        {ch.detail}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                        ch.availableNow ? 'text-[#B8F22C]' : 'text-[#8E939E]'
                      }`}
                    >
                      {ch.statusLabel}
                    </span>
                  </div>
                ))}
              </div>

              {/* Future Authorized ALPR Opt-In Toggle */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#141619] px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Camera className="w-4 h-4 text-[#B8F22C] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">
                      Preparación lectura de placas (ALPR)
                    </p>
                    <p className="text-[11px] text-[#8E939E] mt-0.5 leading-snug">
                      Deja tu credencial lista para pórticos ópticos autorizados sin depender solo
                      de RFID.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyAction === 'alpr'}
                  onClick={handleToggleAlpr}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    credential.alprOptIn
                      ? 'bg-[#B8F22C] text-[#111214] hover:bg-[#C6FA43]'
                      : 'bg-[#24272D] text-white hover:bg-[#2C3038]'
                  }`}
                >
                  {busyAction === 'alpr'
                    ? '...'
                    : credential.alprOptIn
                      ? 'Listo'
                      : 'Activar'}
                </button>
              </div>
            </div>
          )}

          {/* Lifecycle & Navigation Actions */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenRfid(vehicle);
              }}
              className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#24272D] border border-white/[0.08] text-white text-sm font-semibold hover:bg-[#2C3038] transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Radio className="w-4 h-4 text-[#B8F22C]" />
              TAG y servicio
            </button>
            <button
              type="button"
              disabled={isSuspended}
              onClick={() => {
                onClose();
                onGoToMap(vehicle);
              }}
              className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] disabled:opacity-45 transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              Pagar peaje
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>

          {credential && (
            <button
              type="button"
              disabled={busyAction === 'lifecycle'}
              onClick={handleToggleServiceLifecycle}
              className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                credential.status === 'ACTIVE'
                  ? 'border-[#F5B73B]/35 bg-[#272215] text-[#FCD98B] hover:bg-[#312A19]'
                  : 'border-[#B8F22C]/35 bg-[#B8F22C]/10 text-[#B8F22C] hover:bg-[#B8F22C]/15'
              }`}
            >
              {credential.status === 'ACTIVE' ? (
                <>
                  <PauseCircle className="w-4 h-4" />
                  {busyAction === 'lifecycle'
                    ? 'Suspendiendo...'
                    : 'Suspender servicio de esta credencial'}
                </>
              ) : (
                <>
                  <PlayCircle className="w-4 h-4" />
                  {busyAction === 'lifecycle'
                    ? 'Reactivando...'
                    : 'Reactivar servicio de esta credencial'}
                </>
              )}
            </button>
          )}

          <div className="flex items-start gap-2 text-xs text-[#8E939E]">
            <ShieldCheck className="w-4 h-4 text-[#B8F22C] shrink-0 mt-0.5" />
            <span>
              TroPass conserva esta credencial de forma permanente. La activación de TAG físicos o
              lectura ALPR en vía solo ocurre tras confirmación del proveedor autorizado.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
