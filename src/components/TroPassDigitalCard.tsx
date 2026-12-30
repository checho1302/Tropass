import React, { useEffect, useState } from 'react';
import {
  Car,
  Check,
  Copy,
  Plus,
  QrCode,
  Radio,
  ShieldCheck,
} from 'lucide-react';
import { haptics } from '../lib/haptics';
import {
  formatCOP,
  VEHICLE_CATEGORIES,
  type Vehicle,
  type VehicleCategory,
  type VirtualCredential,
} from '../types/tropass';

export function getVehicleStudioImage(category: VehicleCategory): string {
  switch (category) {
    case 'I':
      return '/src/assets/images/vehicle_sedan_suv_1797991144615.jpg';
    case 'II':
      return '/src/assets/images/vehicle_bus_van_1797991143675.jpg';
    case 'VII':
      return '/src/assets/images/vehicle_motorcycle_1797991145742.jpg';
    default:
      return '/src/assets/images/vehicle_heavy_truck_1797991146887.jpg';
  }
}

export function formatPlateDisplay(plate: string): string {
  const clean = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length === 6) {
    return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  }
  return clean;
}

export interface BackendCredentialSyncInfo {
  plate: string;
  tagProviderStatus: string;
  tagReference: string | null;
  intermediaryConfirmed: boolean;
  tollPaymentEnabled: boolean;
  label: string;
  honestyNotice: string;
}

interface TroPassDigitalCardProps {
  vehicle: Vehicle | null;
  credential?: VirtualCredential | null;
  backendSync?: BackendCredentialSyncInfo | null;
  syncedAt?: string | null;
  walletBalance: number;
  autoPayEnabled?: boolean;
  autoRechargeEnabled?: boolean;
  autoRechargeThreshold?: number;
  variant?: 'hero' | 'compact';
  onOpenCredential?: (vehicle: Vehicle) => void;
  onManageRfid?: (vehicle: Vehicle) => void;
  onRecharge?: () => void;
  onRegisterVehicle?: () => void;
}

function ContactlessWaveIcon({ confirmed }: { confirmed: boolean }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 transition-opacity duration-300 text-[#111214] ${
        confirmed ? 'opacity-100' : 'opacity-75'
      }`}
    >
      <path
        d="M8.5 15.5C9.7 13.4 9.7 10.6 8.5 8.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M11.8 17.5C13.7 14.2 13.7 9.8 11.8 6.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M15.1 19.5C17.7 15 17.7 9 15.1 4.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function TroPassDigitalCard({
  vehicle,
  credential,
  backendSync,
  syncedAt,
  walletBalance,
  autoPayEnabled = true,
  autoRechargeEnabled = false,
  autoRechargeThreshold = 30000,
  variant = 'hero',
  onOpenCredential,
  onManageRfid,
  onRecharge,
  onRegisterVehicle,
}: TroPassDigitalCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [vehicle?.category]);

  const studioSrc = getVehicleStudioImage(vehicle?.category ?? 'I');
  const isHero = variant === 'hero';
  const isSuspended = credential?.status === 'SUSPENDED' || vehicle?.status === 'PAUSED';

  // Authoritative intermediary confirmation state:
  // NEVER claim toll payment enabled without confirmation from the authorized IP/REV intermediary.
  const effectiveTagStatus =
    backendSync?.tagProviderStatus ||
    credential?.tagProviderStatus ||
    (vehicle?.rfidStatus === 'ACTIVE'
      ? 'CONFIRMED_BY_PROVIDER'
      : vehicle?.rfidStatus === 'PENDING_CONFIRMATION'
      ? 'PENDING_PROVIDER_CONFIRMATION'
      : vehicle?.rfidStatus === 'REQUESTED'
      ? 'REQUESTED'
      : vehicle?.rfidStatus === 'BLOCKED'
      ? 'SUSPENDED'
      : 'NOT_REQUESTED');

  const isIntermediaryConfirmed =
    !isSuspended &&
    (backendSync?.intermediaryConfirmed ||
      effectiveTagStatus === 'CONFIRMED_BY_PROVIDER' ||
      effectiveTagStatus === 'LINKED');

  const linkageState = (() => {
    if (!vehicle) {
      return {
        label: 'Sin vehículo',
        badgeClass: 'bg-[#16181C] text-white/85',
        honestyLine: 'Registra tu vehículo para emitir tu TAG virtual TroPass.',
      };
    }
    if (isSuspended) {
      return {
        label: 'Suspendido',
        badgeClass: 'bg-[#16181C] text-[#F5B73B]',
        honestyLine: 'Servicio suspendido · No habilitado para pagos en peajes.',
      };
    }
    if (isIntermediaryConfirmed) {
      const ref = backendSync?.tagReference || credential?.tagReference || vehicle.rfidTagCode;
      return {
        label: 'Vinculado',
        badgeClass: 'bg-[#111214] text-[#B8F22C]',
        honestyLine: ref
          ? `Confirmado por intermediario autorizado · TAG ${ref}`
          : 'Confirmado por intermediario autorizado IP/REV.',
      };
    }
    if (effectiveTagStatus === 'PENDING_PROVIDER_CONFIRMATION') {
      return {
        label: 'En validación',
        badgeClass: 'bg-[#16181C] text-[#F5B73B]',
        honestyLine:
          'Aún no habilitado para peajes · Esperando confirmación del intermediario autorizado.',
      };
    }
    if (effectiveTagStatus === 'REQUESTED') {
      return {
        label: 'TAG en trámite',
        badgeClass: 'bg-[#16181C] text-white',
        honestyLine:
          'Aún no habilitado para peajes · Requiere vinculación y confirmación del intermediario.',
      };
    }
    return {
      label: 'Sin vincular',
      badgeClass: 'bg-[#16181C] text-white',
      honestyLine:
        'Aún no habilitado para peajes · Requiere confirmación del intermediario autorizado.',
    };
  })();

  const effectiveAutoPay = Boolean(
    vehicle && !isSuspended && vehicle.autoPayEnabled && autoPayEnabled
  );
  const displayCredentialCode =
    credential?.credentialCode || vehicle?.credentialCode || 'TP-PENDIENTE';

  const handleCopyCode = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!vehicle) return;
    haptics.selection();
    try {
      await navigator.clipboard.writeText(displayCredentialCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const formattedSyncTime = syncedAt
    ? new Date(syncedAt).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <article
      aria-label={
        vehicle
          ? `TAG virtual TroPass para placa ${vehicle.plate}`
          : 'TAG virtual TroPass'
      }
      className={`group relative overflow-hidden rounded-[28px] bg-[#B8F22C] text-[#111214] shadow-[0_20px_50px_-20px_rgba(0,0,0,0.65)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isHero ? 'p-5 sm:p-6' : 'p-5'
      }`}
    >
      {/* Row 1: TroPass Mark + Contactless Wave */}
      <div className="flex items-center justify-between gap-3">
        <span className="font-display text-[20px] font-extrabold tracking-[-0.03em] text-[#111214] leading-none">
          TroPass
        </span>
        <ContactlessWaveIcon confirmed={isIntermediaryConfirmed} />
      </div>

      {/* Row 2: Crisp White Studio Photography Frame */}
      <div
        className={`relative mt-4 overflow-hidden rounded-[20px] bg-white ${
          isHero ? 'h-44 sm:h-52' : 'h-36'
        }`}
      >
        {!imgFailed ? (
          <img
            src={studioSrc}
            alt={
              vehicle
                ? `${vehicle.brand} ${vehicle.model} — ${VEHICLE_CATEGORIES[vehicle.category].label}`
                : 'Vehículo registrado TroPass'
            }
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`w-full h-full object-cover object-center transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03] ${
              isSuspended ? 'opacity-65 grayscale-[45%]' : ''
            }`}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-[#F3F4F6]">
            <Car className="w-12 h-12 text-[#111214]/30" />
          </div>
        )}

        {vehicle && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/65 via-black/25 to-transparent flex items-end justify-between px-3.5 pb-2.5 text-white">
            <div className="min-w-0">
              <p className="font-display text-xs font-semibold truncate">
                {vehicle.brand} {vehicle.model}
              </p>
              <p className="text-[10.5px] text-white/80 truncate">
                {vehicle.year} · {VEHICLE_CATEGORIES[vehicle.category].label}
              </p>
            </div>
            <span className="font-mono text-[10px] font-bold text-[#B8F22C] bg-[#111214]/85 px-2 py-0.5 rounded-md shrink-0">
              Cat. {vehicle.category}
            </span>
          </div>
        )}
      </div>

      {/* Row 3: Vehicle Plate + Charcoal Linkage Status */}
      {vehicle ? (
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <p className="font-display tabular-nums text-[26px] sm:text-[28px] font-extrabold tracking-[0.02em] text-[#111214] leading-none">
              {formatPlateDisplay(vehicle.plate)}
            </p>

            <span
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ${linkageState.badgeClass}`}
            >
              {isIntermediaryConfirmed && <ShieldCheck className="w-3.5 h-3.5 shrink-0" />}
              {linkageState.label}
            </span>
          </div>

          <p className="text-[11.5px] font-medium text-[#111214]/75 leading-snug">
            {linkageState.honestyLine}
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <p className="font-display text-lg font-bold text-[#111214]">
            Emite tu primer TAG virtual
          </p>
          <p className="text-xs font-medium text-[#111214]/75 leading-relaxed">
            Registra tu placa colombiana para activar tu tarjeta TroPass y administrarla desde tu
            teléfono.
          </p>
          {onRegisterVehicle && (
            <button
              type="button"
              onClick={() => {
                haptics.impact();
                onRegisterVehicle();
              }}
              className="min-h-[44px] px-4 rounded-xl bg-[#111214] text-white text-xs font-bold hover:bg-[#1E2126] active:scale-[0.98] transition-all inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#B8F22C]" />
              Registrar vehículo
            </button>
          )}
        </div>
      )}

      {/* Clean Carbon Hairline Divider */}
      <div className="my-4 border-t border-[#111214]/20" />

      {/* Row 4: Real-Time Balance + Auto-Pay State */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#111214]/75">Saldo disponible</p>
          <p
            className={`font-display tabular-nums font-extrabold tracking-[-0.025em] text-[#111214] mt-1 ${
              isHero ? 'text-[32px] sm:text-[36px] leading-none' : 'text-[26px] leading-none'
            }`}
          >
            {formatCOP(walletBalance)}
          </p>
          {isHero && (
            <p className="text-[11px] font-medium text-[#111214]/65 mt-1.5">
              {autoRechargeEnabled
                ? `Auto-recarga bajo ${formatCOP(autoRechargeThreshold)}`
                : 'Recarga manual activa'}
            </p>
          )}
        </div>

        <div className="text-right shrink-0">
          <p className="text-[11px] font-medium text-[#111214]/70">Pago automático</p>
          <p className="text-xs font-bold text-[#111214] mt-0.5">
            {effectiveAutoPay ? 'Activo' : 'Pausado'}
          </p>
        </div>
      </div>

      {/* Row 5: Unique TroPass Identifier + Live Sync */}
      <div className="mt-4 pt-3 border-t border-[#111214]/15 flex items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={handleCopyCode}
          disabled={!vehicle}
          className="font-mono font-semibold text-[#111214]/85 hover:text-[#111214] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-default truncate"
          aria-label="Copiar identificador único TroPass"
        >
          <span className="truncate">{displayCredentialCode}</span>
          {vehicle &&
            (copiedCode ? (
              <Check className="w-3.5 h-3.5 text-[#111214] shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#111214]/60 shrink-0" />
            ))}
        </button>

        <span className="font-mono text-[10.5px] font-medium text-[#111214]/65 whitespace-nowrap shrink-0">
          {formattedSyncTime ? `Sinc. ${formattedSyncTime}` : 'Tiempo real'}
        </span>
      </div>

      {/* Compact inline actions for VehiclesView grid */}
      {!isHero && vehicle && (onOpenCredential || onManageRfid || onRecharge) && (
        <div className="mt-4 pt-3 border-t border-[#111214]/15 flex flex-wrap items-center gap-2">
          {onOpenCredential && (
            <button
              type="button"
              onClick={() => {
                haptics.selection();
                onOpenCredential(vehicle);
              }}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#111214] hover:bg-[#1E2126] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-[#B8F22C]" />
              Credencial
            </button>
          )}
          {onManageRfid && (
            <button
              type="button"
              onClick={() => {
                haptics.selection();
                onManageRfid(vehicle);
              }}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#111214]/12 hover:bg-[#111214]/20 text-[#111214] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Radio className="w-3.5 h-3.5" />
              TAG y servicio
            </button>
          )}
          {onRecharge && (
            <button
              type="button"
              onClick={() => {
                haptics.selection();
                onRecharge();
              }}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#111214] hover:bg-[#1E2126] text-[#B8F22C] text-xs font-bold inline-flex items-center gap-1 cursor-pointer ml-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              Recargar
            </button>
          )}
        </div>
      )}
    </article>
  );
}
