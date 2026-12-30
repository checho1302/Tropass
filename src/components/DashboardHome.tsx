import React from 'react';
import {
  ArrowLeftRight,
  Car,
  ChevronRight,
  MapPin,
  Plus,
  Radio,
} from 'lucide-react';
import { useTroPass } from '../context/TroPassContext';
import {
  formatCOP,
  formatDateCO,
  PAYMENT_METHOD_LABELS,
  type Transaction,
  type Vehicle,
} from '../types/tropass';
import { TroPassWalletCarousel } from './TroPassWalletCarousel';

export type AppTab = 'home' | 'vehicles' | 'wallet' | 'map' | 'profile';

interface DashboardHomeProps {
  onNavigate: (tab: AppTab) => void;
  onOpenCredential: (vehicle: Vehicle) => void;
  onManageRfid: (vehicle: Vehicle) => void;
  onOpenQuickRecharge: () => void;
  onOpenRegisterVehicle: () => void;
  onSelectTransaction: (tx: Transaction) => void;
}

export function DashboardHome({
  onNavigate,
  onOpenCredential,
  onManageRfid,
  onOpenQuickRecharge,
  onOpenRegisterVehicle,
  onSelectTransaction,
}: DashboardHomeProps) {
  const { profile, vehicles, credentials, getCredentialByVehicleId, transactions } = useTroPass();
  const activeVehiclesCount = vehicles.filter((v) => v.status === 'ACTIVE').length;
  const activeCredentialsCount = credentials.filter((c) => c.status === 'ACTIVE').length;

  const now = new Date();
  const monthlyTollSpend = transactions
    .filter((tx) => {
      if (tx.type !== 'TOLL') return false;
      const d = tx.createdAt?.toDate?.();
      if (!d) return true;
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    })
    .reduce((sum, tx) => sum + tx.amount, 0);

  const monthlyTollCount = transactions.filter((tx) => {
    if (tx.type !== 'TOLL') return false;
    const d = tx.createdAt?.toDate?.();
    if (!d) return true;
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;

  const recentTransactions = transactions.slice(0, 5);
  const firstName = (profile?.fullName || 'Conductor').split(' ')[0];
  const isLowBalance =
    profile != null &&
    profile.walletBalance < Math.max(profile.autoRechargeThreshold || 20000, 15000);

  return (
    <div className="space-y-8 animate-tropass-enter">
      {/* Desktop Editorial Header (hidden on compact mobile so the lime TAG card owns the first screen like Troppa) */}
      <div className="hidden sm:flex sm:items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-[#8E939E]">
            {profile?.city || 'Colombia'} · Pagos de movilidad
          </p>
          <h1 className="font-display text-3xl sm:text-[34px] font-bold text-white leading-tight mt-1">
            Hola, {firstName}
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#1A1C20] border border-white/[0.08] text-[13px] font-semibold text-white hover:bg-[#24272D] active:scale-[0.98] transition-all inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <MapPin className="w-4 h-4 text-[#B8F22C]" />
            Mapa de peajes
          </button>
          <button
            type="button"
            onClick={onOpenRegisterVehicle}
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-[#B8F22C] text-[#111214] text-[13px] font-bold hover:bg-[#C6FA43] active:scale-[0.98] transition-all inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nuevo vehículo
          </button>
        </div>
      </div>

      {/* Dominant Hero Section: Protagonist Lime TAG Card + Graphite Companion Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          <TroPassWalletCarousel
            vehicles={vehicles}
            getCredentialByVehicleId={getCredentialByVehicleId}
            walletBalance={profile?.walletBalance ?? 0}
            autoPayEnabled={profile?.autoPayEnabled ?? true}
            autoRechargeEnabled={profile?.autoRechargeEnabled ?? false}
            autoRechargeThreshold={profile?.autoRechargeThreshold ?? 30000}
            onRecharge={onOpenQuickRecharge}
            onOpenMovements={() => onNavigate('wallet')}
            onManageVehicle={onOpenCredential}
            onManageRfid={onManageRfid}
            onRegisterVehicle={onOpenRegisterVehicle}
          />

          {isLowBalance && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 rounded-2xl bg-[#272215] border border-[#F5B73B]/30 text-xs text-[#FCD98B]">
              <span>
                Tu saldo disponible está por debajo del umbral recomendado para tu próximo recorrido.
              </span>
              <button
                type="button"
                onClick={onOpenQuickRecharge}
                className="font-bold text-[#B8F22C] underline underline-offset-2 whitespace-nowrap cursor-pointer"
              >
                Recargar ahora
              </button>
            </div>
          )}
        </div>

        {/* Right Companion Column: Graphite Operational Summary */}
        <div className="lg:col-span-5 space-y-4">
          <button
            type="button"
            onClick={() => onNavigate('wallet')}
            className="w-full text-left rounded-[24px] surface-card p-6 hover:bg-[#22252A] transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#A0A4AD]">Peajes este mes</span>
              <ChevronRight className="w-4 h-4 text-[#8E939E]" />
            </div>
            <p className="font-mono tabular-nums text-2xl font-bold text-white mt-2">
              {formatCOP(monthlyTollSpend)}
            </p>
            <p className="text-xs text-[#8E939E] mt-1.5">
              {monthlyTollCount === 1
                ? '1 paso electrónico registrado'
                : `${monthlyTollCount} pasos electrónicos registrados`}
            </p>
          </button>

          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onNavigate('vehicles')}
              className="text-left rounded-[24px] surface-card p-5 hover:bg-[#22252A] transition-colors cursor-pointer"
            >
              <Car className="w-5 h-5 text-white stroke-[1.8]" />
              <p className="font-mono tabular-nums text-2xl font-bold text-white mt-4">
                {activeVehiclesCount}
              </p>
              <p className="text-xs text-[#8E939E] mt-0.5">Vehículos</p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('vehicles')}
              className="text-left rounded-[24px] surface-card p-5 hover:bg-[#22252A] transition-colors cursor-pointer"
            >
              <Radio className="w-5 h-5 text-[#B8F22C] stroke-[1.8]" />
              <p className="font-mono tabular-nums text-2xl font-bold text-white mt-4">
                {activeCredentialsCount}
              </p>
              <p className="text-xs text-[#8E939E] mt-0.5">Credenciales</p>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="w-full text-left rounded-[24px] surface-card p-5 hover:bg-[#22252A] transition-colors flex items-center justify-between gap-3 cursor-pointer"
          >
            <div>
              <p className="text-sm font-semibold text-white">Pagar en corredor vial</p>
              <p className="text-xs text-[#8E939E] mt-0.5">
                Consulta tarifas y autoriza tu paso
              </p>
            </div>
            <div className="w-10 h-10 rounded-2xl bg-[#24272D] flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4 text-[#B8F22C]" />
            </div>
          </button>
        </div>
      </div>

      {/* Recent Activity Ledger — Troppa Clean Minimalist List */}
      <section aria-label="Actividad reciente" className="space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-white">Actividad reciente</h2>
          <button
            type="button"
            onClick={() => onNavigate('wallet')}
            className="min-h-[40px] px-2 text-xs font-semibold text-[#B8F22C] hover:text-[#C6FA43] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            Ver todo
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-[24px] surface-card divide-y divide-white/[0.06] overflow-hidden">
          {recentTransactions.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-semibold text-white">Sin movimientos registrados</p>
              <p className="text-xs text-[#8E939E] mt-1">
                Tus recargas de billetera y pagos de peaje aparecerán aquí en tiempo real.
              </p>
            </div>
          ) : (
            recentTransactions.map((tx) => {
              const isCredit = tx.direction === 'CREDIT';
              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onSelectTransaction(tx)}
                  className="w-full min-h-[72px] px-5 py-4 flex items-center justify-between gap-4 hover:bg-[#22252A] transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-[#24272D] flex items-center justify-center shrink-0">
                      <ArrowLeftRight className="w-[18px] h-[18px] text-[#B8F22C] stroke-[2]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-white truncate">{tx.title}</p>
                      <p className="text-xs text-[#8E939E] truncate mt-0.5">
                        {tx.vehiclePlate ? `${tx.vehiclePlate} · ` : ''}
                        {PAYMENT_METHOD_LABELS[tx.paymentMethod]} · {formatDateCO(tx.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-display tabular-nums text-[15px] font-bold ${
                        isCredit ? 'text-[#B8F22C]' : 'text-white'
                      }`}
                    >
                      {isCredit ? '+' : '-'}
                      {formatCOP(tx.amount)}
                    </p>
                    <p className="font-mono tabular-nums text-[10.5px] text-[#707580] mt-0.5">
                      {tx.referenceCode}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
