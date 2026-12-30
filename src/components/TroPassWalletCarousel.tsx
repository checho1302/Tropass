import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  History,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { haptics } from '../lib/haptics';
import {
  walletPassClient,
  type AppleWalletPassResponse,
  type GoogleWalletPassResponse,
  type WalletPassesSyncResponse,
} from '../services/api/walletPassClient';
import type { Vehicle, VirtualCredential } from '../types/tropass';
import {
  TroPassDigitalCard,
  type BackendCredentialSyncInfo,
} from './TroPassDigitalCard';

interface TroPassWalletCarouselProps {
  vehicles: Vehicle[];
  getCredentialByVehicleId: (vehicleId: string) => VirtualCredential | undefined;
  walletBalance: number;
  autoPayEnabled: boolean;
  autoRechargeEnabled: boolean;
  autoRechargeThreshold: number;
  onRecharge: () => void;
  onOpenMovements: () => void;
  onManageVehicle: (vehicle: Vehicle) => void;
  onManageRfid: (vehicle: Vehicle) => void;
  onRegisterVehicle: () => void;
}

function AppleWalletMark() {
  return (
    <svg width="18" height="15" viewBox="0 0 24 19" fill="none" aria-hidden="true" className="shrink-0">
      <rect x="1" y="1" width="22" height="17" rx="3.5" fill="#181A1E" stroke="rgba(255,255,255,0.28)" />
      <rect x="3" y="3.2" width="18" height="3.2" rx="1" fill="#B8F22C" />
      <rect x="3" y="6.8" width="18" height="3.2" rx="1" fill="#E5E7EB" />
      <rect x="3" y="10.4" width="18" height="3.2" rx="1" fill="#9CA3AF" />
      <path d="M1 12.2H8.5C9.3 13.7 10.6 14.5 12 14.5C13.4 14.5 14.7 13.7 15.5 12.2H23V14.5C23 16.4 21.4 18 19.5 18H4.5C2.6 18 1 16.4 1 14.5V12.2Z" fill="#2A2E35" />
    </svg>
  );
}

function GoogleWalletMark() {
  return (
    <svg width="18" height="15" viewBox="0 0 24 19" fill="none" aria-hidden="true" className="shrink-0">
      <rect x="2" y="2" width="20" height="4.8" rx="2.4" fill="#B8F22C" />
      <rect x="2" y="5.6" width="20" height="4.8" rx="2.4" fill="#FFFFFF" fillOpacity="0.88" />
      <rect x="2" y="9.2" width="20" height="4.8" rx="2.4" fill="#9CA3AF" />
      <rect x="2" y="12.8" width="20" height="4.8" rx="2.4" fill="#4B5563" />
    </svg>
  );
}

export function TroPassWalletCarousel({
  vehicles,
  getCredentialByVehicleId,
  walletBalance,
  autoPayEnabled,
  autoRechargeEnabled,
  autoRechargeThreshold,
  onRecharge,
  onOpenMovements,
  onManageVehicle,
  onManageRfid,
  onRegisterVehicle,
}: TroPassWalletCarouselProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [syncState, setSyncState] = useState<WalletPassesSyncResponse | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [walletBusy, setWalletBusy] = useState<'apple' | 'google' | null>(null);
  const [walletSheet, setWalletSheet] = useState<
    AppleWalletPassResponse | GoogleWalletPassResponse | null
  >(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  useEffect(() => {
    if (activeIndex >= vehicles.length && vehicles.length > 0) {
      setActiveIndex(0);
    }
  }, [vehicles.length, activeIndex]);

  const refreshBackendSync = useCallback(async () => {
    setSyncing(true);
    try {
      const data = await walletPassClient.getSyncStatus();
      setSyncState(data);
    } catch {
      // Keep live Firestore snapshot smoothly
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void refreshBackendSync();
  }, [refreshBackendSync, vehicles.length, walletBalance]);

  const scrollToIndex = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(index, vehicles.length - 1));
      setActiveIndex(clamped);
      haptics.selection();
      const container = scrollerRef.current;
      if (!container) return;
      const child = container.children[clamped] as HTMLElement | undefined;
      if (child) {
        child.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    },
    [vehicles.length]
  );

  const handleScroll = useCallback(() => {
    const container = scrollerRef.current;
    if (!container || vehicles.length <= 1) return;
    const containerCenter = container.scrollLeft + container.clientWidth / 2;
    let closestIdx = 0;
    let closestDist = Infinity;

    for (let i = 0; i < container.children.length; i += 1) {
      const el = container.children[i] as HTMLElement;
      const elCenter = el.offsetLeft + el.offsetWidth / 2;
      const dist = Math.abs(containerCenter - elCenter);
      if (dist < closestDist) {
        closestDist = dist;
        closestIdx = i;
      }
    }

    setActiveIndex((prev) => {
      if (prev !== closestIdx) {
        haptics.selection();
      }
      return closestIdx;
    });
  }, [vehicles.length]);

  const activeVehicle = vehicles[activeIndex] || vehicles[0] || null;
  const activeCredential = activeVehicle ? getCredentialByVehicleId(activeVehicle.id) : null;

  const findBackendSync = (plate: string): BackendCredentialSyncInfo | null => {
    if (!syncState) return null;
    return (
      syncState.backendCredentials.find(
        (c) => c.plate.toUpperCase() === plate.toUpperCase()
      ) ?? null
    );
  };

  const buildPassRequest = (vehicle: Vehicle, cred?: VirtualCredential | null) => ({
    plate: vehicle.plate,
    credentialCode: cred?.credentialCode || vehicle.credentialCode,
    brand: vehicle.brand,
    model: vehicle.model,
    category: vehicle.category,
    walletBalanceCop: walletBalance,
    autoPayEnabled: Boolean(vehicle.autoPayEnabled && autoPayEnabled),
    tagProviderStatus:
      cred?.tagProviderStatus ||
      (vehicle.rfidStatus === 'ACTIVE'
        ? 'CONFIRMED_BY_PROVIDER'
        : vehicle.rfidStatus === 'PENDING_CONFIRMATION'
        ? 'PENDING_PROVIDER_CONFIRMATION'
        : 'NOT_REQUESTED'),
    tagReference: cred?.tagReference || vehicle.rfidTagCode || null,
    credentialStatus: cred?.status || (vehicle.status === 'PAUSED' ? 'SUSPENDED' : 'ACTIVE'),
  });

  const handleAddToAppleWallet = async () => {
    if (!activeVehicle) return;
    haptics.impact();
    setWalletError(null);
    setWalletBusy('apple');
    try {
      const res = await walletPassClient.prepareAppleWalletPass(
        buildPassRequest(activeVehicle, activeCredential)
      );
      setWalletSheet(res);
      haptics.success();
    } catch (err) {
      setWalletError(
        err instanceof Error ? err.message : 'No se pudo preparar la credencial para Apple Wallet.'
      );
    } finally {
      setWalletBusy(null);
    }
  };

  const handleAddToGoogleWallet = async () => {
    if (!activeVehicle) return;
    haptics.impact();
    setWalletError(null);
    setWalletBusy('google');
    try {
      const res = await walletPassClient.prepareGoogleWalletPass(
        buildPassRequest(activeVehicle, activeCredential)
      );
      setWalletSheet(res);
      haptics.success();
    } catch (err) {
      setWalletError(
        err instanceof Error ? err.message : 'No se pudo preparar la credencial para Google Wallet.'
      );
    } finally {
      setWalletBusy(null);
    }
  };

  const handleDownloadWalletSpec = () => {
    if (!walletSheet) return;
    haptics.selection();
    const isApple = walletSheet.provider === 'APPLE_WALLET';
    const payload = isApple ? walletSheet.passJson : walletSheet.genericObject;
    const filename = isApple
      ? `tropass-${walletSheet.serialNumber}-pass.json`
      : `tropass-google-wallet-${activeVehicle?.plate || 'pass'}.json`;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Carousel Meta Strip (only when multiple vehicles or manual sync) */}
      {vehicles.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-white/90">
              {vehicles.length > 1
                ? `Vehículo ${activeIndex + 1} de ${vehicles.length}`
                : 'TAG virtual TroPass'}
            </span>
            {vehicles.length > 1 && (
              <span className="text-[11px] text-[#8E939E] hidden sm:inline">
                · Desliza horizontalmente para cambiar
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                haptics.selection();
                void refreshBackendSync();
              }}
              aria-label="Sincronizar credencial con el servidor"
              className="min-h-[34px] px-3 rounded-xl bg-[#1A1C20] border border-white/[0.07] text-[11px] font-semibold text-[#A0A4AD] hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin text-[#B8F22C]' : ''}`} />
              <span className="hidden sm:inline">Sincronizar</span>
            </button>

            {vehicles.length > 1 && (
              <div className="hidden sm:flex items-center gap-1">
                <button
                  type="button"
                  disabled={activeIndex === 0}
                  onClick={() => scrollToIndex(activeIndex - 1)}
                  aria-label="Vehículo anterior"
                  className="w-8 h-8 rounded-full bg-[#1A1C20] border border-white/[0.08] flex items-center justify-center text-white disabled:opacity-30 hover:bg-[#24272D] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={activeIndex === vehicles.length - 1}
                  onClick={() => scrollToIndex(activeIndex + 1)}
                  aria-label="Siguiente vehículo"
                  className="w-8 h-8 rounded-full bg-[#1A1C20] border border-white/[0.08] flex items-center justify-center text-white disabled:opacity-30 hover:bg-[#24272D] transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Horizontal Swipeable Lime TAG Deck */}
      {vehicles.length === 0 ? (
        <TroPassDigitalCard
          vehicle={null}
          walletBalance={walletBalance}
          autoPayEnabled={autoPayEnabled}
          autoRechargeEnabled={autoRechargeEnabled}
          autoRechargeThreshold={autoRechargeThreshold}
          variant="hero"
          onRegisterVehicle={onRegisterVehicle}
        />
      ) : (
        <div
          ref={scrollerRef}
          onScroll={handleScroll}
          className={`flex gap-3.5 overflow-x-auto snap-x snap-mandatory no-scrollbar scroll-smooth pb-1 ${
            vehicles.length > 1 ? '-mx-1 px-1' : ''
          }`}
          aria-label="Carrusel de tarjetas digitales TroPass"
        >
          {vehicles.map((veh, idx) => {
            const cred = getCredentialByVehicleId(veh.id);
            const isCurrent = idx === activeIndex;
            return (
              <div
                key={veh.id}
                className={`snap-center shrink-0 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  vehicles.length > 1 ? 'w-[91%] sm:w-[88%]' : 'w-full'
                } ${isCurrent ? 'scale-100 opacity-100' : 'scale-[0.975] opacity-75'}`}
                onClick={() => {
                  if (!isCurrent) scrollToIndex(idx);
                }}
              >
                <TroPassDigitalCard
                  vehicle={veh}
                  credential={cred}
                  backendSync={findBackendSync(veh.plate)}
                  syncedAt={syncState?.syncedAt ?? null}
                  walletBalance={walletBalance}
                  autoPayEnabled={autoPayEnabled}
                  autoRechargeEnabled={autoRechargeEnabled}
                  autoRechargeThreshold={autoRechargeThreshold}
                  variant="hero"
                  onOpenCredential={onManageVehicle}
                  onManageRfid={onManageRfid}
                  onRecharge={onRecharge}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Dots */}
      {vehicles.length > 1 && (
        <div className="flex items-center justify-center gap-2 pt-0.5">
          {vehicles.map((veh, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={veh.id}
                type="button"
                onClick={() => scrollToIndex(idx)}
                aria-label={`Ver credencial ${veh.plate}`}
                className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                  active ? 'w-7 bg-[#B8F22C]' : 'w-2 bg-white/25 hover:bg-white/45'
                }`}
              />
            );
          })}
        </div>
      )}

      {/* Troppa Primary Action Pair: Vibrant Lime Recargar + Graphite Movimientos */}
      {activeVehicle && (
        <div className="space-y-3 pt-1">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                haptics.impact();
                onRecharge();
              }}
              className="min-h-[86px] rounded-[22px] bg-[#B8F22C] hover:bg-[#C6FA43] active:scale-[0.98] text-[#111214] py-4 px-4 flex flex-col items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Wallet className="w-[22px] h-[22px] stroke-[2]" />
              <span className="font-display text-[15px] font-bold tracking-[-0.01em]">
                Recargar
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                haptics.selection();
                onOpenMovements();
              }}
              className="min-h-[86px] rounded-[22px] bg-[#24272D] hover:bg-[#2C3038] border border-white/[0.06] active:scale-[0.98] text-white py-4 px-4 flex flex-col items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <History className="w-[22px] h-[22px] stroke-[1.9]" />
              <span className="font-display text-[15px] font-bold tracking-[-0.01em]">
                Movimientos
              </span>
            </button>
          </div>

          {/* Secondary Utility Controls: Manage Credential + Official Apple/Google Wallet */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => {
                haptics.selection();
                onManageVehicle(activeVehicle);
              }}
              className="min-h-[46px] px-4 rounded-2xl bg-[#1A1C20] hover:bg-[#24272D] border border-white/[0.07] active:scale-[0.985] text-white transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <Settings2 className="w-4 h-4 text-[#B8F22C]" />
              <span className="text-xs font-semibold whitespace-nowrap">Gestionar TAG</span>
            </button>

            <button
              type="button"
              disabled={walletBusy !== null}
              onClick={() => void handleAddToAppleWallet()}
              className="min-h-[46px] px-4 rounded-2xl bg-[#1A1C20] hover:bg-[#24272D] border border-white/[0.07] active:scale-[0.985] text-white transition-all flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <AppleWalletMark />
              <span className="text-xs font-semibold whitespace-nowrap">
                {walletBusy === 'apple' ? 'Preparando...' : 'Apple Wallet'}
              </span>
            </button>

            <button
              type="button"
              disabled={walletBusy !== null}
              onClick={() => void handleAddToGoogleWallet()}
              className="min-h-[46px] px-4 rounded-2xl bg-[#1A1C20] hover:bg-[#24272D] border border-white/[0.07] active:scale-[0.985] text-white transition-all flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <GoogleWalletMark />
              <span className="text-xs font-semibold whitespace-nowrap">
                {walletBusy === 'google' ? 'Preparando...' : 'Google Wallet'}
              </span>
            </button>
          </div>

          {walletError && (
            <div
              role="alert"
              className="rounded-2xl bg-[#2A181A] border border-[#F05252]/35 px-4 py-3 text-xs text-[#FCA5A5]"
            >
              {walletError}
            </div>
          )}
        </div>
      )}

      {/* Official Wallet Pass Sheet (Graphite Dark) */}
      {walletSheet && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-tropass-fade"
          role="dialog"
          aria-modal="true"
          aria-label="Integración con billetera del teléfono"
        >
          <div className="w-full sm:max-w-md bg-[#1A1C20] border border-white/[0.09] text-white rounded-t-[28px] sm:rounded-[28px] p-6 space-y-5 shadow-2xl animate-tropass-sheet max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#B8F22C]">
                  {walletSheet.provider === 'APPLE_WALLET'
                    ? 'Apple Wallet · PassKit'
                    : 'Google Wallet · Generic Pass API'}
                </p>
                <h3 className="font-display text-lg font-bold text-white mt-0.5">
                  Credencial lista para tu billetera
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setWalletSheet(null)}
                aria-label="Cerrar"
                className="w-9 h-9 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#A0A4AD] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#24272D] p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#A0A4AD]">Placa vinculada</span>
                <span className="font-mono font-bold text-white">{activeVehicle?.plate}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#A0A4AD]">Estado en peajes</span>
                <span
                  className={`font-semibold ${
                    walletSheet.intermediary.intermediaryConfirmed
                      ? 'text-[#B8F22C]'
                      : 'text-[#F5B73B]'
                  }`}
                >
                  {walletSheet.intermediary.label}
                </span>
              </div>
              <p className="text-[11px] text-[#A0A4AD] pt-2 border-t border-white/[0.08] leading-relaxed">
                {walletSheet.intermediary.honestyNotice}
              </p>
            </div>

            {walletSheet.provider === 'GOOGLE_WALLET' && walletSheet.saveUrl && (
              <a
                href={walletSheet.saveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] flex items-center justify-center gap-2"
              >
                <ExternalLink className="w-4 h-4" />
                Abrir y guardar en Google Wallet
              </a>
            )}

            {walletSheet.setupRequirements && (
              <div className="rounded-2xl border border-white/[0.09] bg-[#141619] p-4 flex items-start gap-2.5 text-xs text-[#A0A4AD]">
                <ShieldCheck className="w-4 h-4 text-[#B8F22C] shrink-0 mt-0.5" />
                <p className="leading-relaxed">{walletSheet.setupRequirements}</p>
              </div>
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleDownloadWalletSpec}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Descargar especificación
              </button>
              <button
                type="button"
                onClick={() => setWalletSheet(null)}
                className="min-h-[44px] px-4 rounded-xl bg-[#24272D] text-white text-xs font-semibold hover:bg-[#2C3038] cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
