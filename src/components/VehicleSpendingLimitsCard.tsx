import React, { useEffect, useMemo, useState } from 'react';
import { Car, Gauge, Save, ShieldAlert } from 'lucide-react';
import { useTroPass } from '../context/TroPassContext';
import { troPassApi } from '../services/api/tropassClient';
import { formatCOP } from '../types/tropass';

interface VehicleSpendingLimitsCardProps {
  onShowToast: (msg: string) => void;
}

export function VehicleSpendingLimitsCard({ onShowToast }: VehicleSpendingLimitsCardProps) {
  const { user, vehicles, vehicleLimits, transactions } = useTroPass();
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('');
  const [enabled, setEnabled] = useState(true);
  const [dailyLimit, setDailyLimit] = useState('120000');
  const [monthlyLimit, setMonthlyLimit] = useState('1200000');
  const [perPassageMax, setPerPassageMax] = useState('60000');
  const [alertAtPercent, setAlertAtPercent] = useState('80');
  const [blockWhenExceeded, setBlockWhenExceeded] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!selectedVehicleId && vehicles.length > 0) {
      setSelectedVehicleId(vehicles[0].id);
    }
  }, [vehicles, selectedVehicleId]);

  const activeVehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) ?? vehicles[0] ?? null,
    [vehicles, selectedVehicleId]
  );

  const existingLimit = useMemo(
    () => (activeVehicle ? vehicleLimits.find((l) => l.vehicleId === activeVehicle.id) ?? null : null),
    [activeVehicle, vehicleLimits]
  );

  useEffect(() => {
    if (existingLimit) {
      setEnabled(existingLimit.enabled);
      setDailyLimit(String(existingLimit.dailyLimitCop));
      setMonthlyLimit(String(existingLimit.monthlyLimitCop));
      setPerPassageMax(String(existingLimit.perPassageMaxCop));
      setAlertAtPercent(String(existingLimit.alertAtPercent));
      setBlockWhenExceeded(existingLimit.blockWhenExceeded);
    } else if (activeVehicle) {
      setEnabled(false);
      setDailyLimit('120000');
      setMonthlyLimit('1200000');
      setPerPassageMax('60000');
      setAlertAtPercent('80');
      setBlockWhenExceeded(true);
    }
  }, [existingLimit, activeVehicle]);

  const consumptionByVehicle = useMemo(() => {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const map = new Map<string, { daily: number; monthly: number }>();
    for (const v of vehicles) {
      map.set(v.id, { daily: 0, monthly: 0 });
    }

    for (const tx of transactions) {
      if (tx.direction !== 'DEBIT' || !tx.vehicleId) continue;
      const entry = map.get(tx.vehicleId);
      if (!entry) continue;
      const tsMs = tx.createdAt?.toMillis?.() ?? 0;
      if (tsMs >= startOfMonth) entry.monthly += tx.amount;
      if (tsMs >= startOfDay) entry.daily += tx.amount;
    }
    return map;
  }, [vehicles, transactions]);

  const activeSpend = activeVehicle
    ? consumptionByVehicle.get(activeVehicle.id) ?? { daily: 0, monthly: 0 }
    : { daily: 0, monthly: 0 };

  const dailyNumeric = Math.max(0, Number(dailyLimit) || 0);
  const monthlyNumeric = Math.max(0, Number(monthlyLimit) || 0);
  const dailyPct = dailyNumeric > 0 ? Math.min(100, Math.round((activeSpend.daily / dailyNumeric) * 100)) : 0;
  const monthlyPct =
    monthlyNumeric > 0 ? Math.min(100, Math.round((activeSpend.monthly / monthlyNumeric) * 100)) : 0;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeVehicle) return;
    setSaving(true);
    try {
      await troPassApi.saveVehicleSpendingLimit(
        user.uid,
        activeVehicle,
        {
          dailyLimitCop: Number(dailyLimit) || 0,
          monthlyLimitCop: Number(monthlyLimit) || 0,
          perPassageMaxCop: Number(perPassageMax) || 0,
          alertAtPercent: Number(alertAtPercent) || 80,
          blockWhenExceeded,
          enabled,
        },
        existingLimit
      );
      onShowToast(
        enabled
          ? `Límites de gasto activados para ${activeVehicle.plate}.`
          : `Control de gasto desactivado para ${activeVehicle.plate}.`
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'No se pudieron guardar los límites del vehículo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-3xl surface-card p-6 sm:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-5 border-b border-white/[0.07]">
        <div>
          <p className="text-[12px] font-semibold text-[#B8F22C] inline-flex items-center gap-1.5">
            <Gauge className="w-4 h-4" />
            Control presupuestal por placa
          </p>
          <h2 className="font-display text-xl font-bold text-white mt-1">
            Límites de gasto por vehículo
          </h2>
          <p className="text-[13px] text-[#A0A4AD] mt-0.5">
            Define topes diarios, mensuales y por peaje. TroPass alerta o detiene el débito automático si se superan.
          </p>
        </div>
      </div>

      {vehicles.length === 0 ? (
        <div className="rounded-2xl bg-[#24272D] p-6 text-center space-y-1.5">
          <Car className="w-6 h-6 text-[#A0A4AD] mx-auto" />
          <p className="text-sm font-semibold text-white">No tienes vehículos registrados</p>
          <p className="text-xs text-[#A0A4AD]">
            Registra un vehículo en la pestaña Vehículos para configurar sus límites de gasto en peajes.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Vehicle Selector + Live Usage Bars */}
          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-semibold text-white">Selecciona un vehículo</p>
            <div className="space-y-2">
              {vehicles.map((v) => {
                const lim = vehicleLimits.find((l) => l.vehicleId === v.id);
                const spend = consumptionByVehicle.get(v.id) ?? { daily: 0, monthly: 0 };
                const selected = activeVehicle?.id === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVehicleId(v.id)}
                    className={`w-full rounded-2xl p-4 text-left transition-all border cursor-pointer ${
                      selected
                        ? 'bg-[#B8F22C] text-[#111214] border-[#B8F22C]'
                        : 'bg-[#24272D] text-white border-white/[0.06] hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-bold">{v.plate}</span>
                      <span
                        className={`text-[11px] font-semibold ${
                          selected
                            ? lim?.enabled
                              ? 'text-[#111214]'
                              : 'text-[#111214]/65'
                            : lim?.enabled
                              ? 'text-[#B8F22C]'
                              : 'text-[#8E939E]'
                        }`}
                      >
                        {lim?.enabled ? 'Límite activo' : 'Sin límite'}
                      </span>
                    </div>
                    <p
                      className={`text-xs mt-0.5 truncate ${
                        selected ? 'text-[#111214]/75' : 'text-[#A0A4AD]'
                      }`}
                    >
                      {v.brand} {v.model} · Cat. {v.category}
                    </p>
                    <p
                      className={`font-mono tabular-nums text-[11px] mt-2 ${
                        selected ? 'text-[#111214]/85 font-semibold' : 'text-[#A0A4AD]'
                      }`}
                    >
                      Hoy {formatCOP(spend.daily)} · Mes {formatCOP(spend.monthly)}
                    </p>
                  </button>
                );
              })}
            </div>

            {activeVehicle && (
              <div className="rounded-2xl bg-[#24272D] p-4 space-y-3 mt-4 border border-white/[0.06]">
                <p className="text-xs font-semibold text-white">
                  Consumo actual · <span className="font-mono text-[#B8F22C]">{activeVehicle.plate}</span>
                </p>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#A0A4AD]">Diario</span>
                    <span className="font-mono tabular-nums font-semibold text-white">
                      {formatCOP(activeSpend.daily)} / {dailyNumeric > 0 ? formatCOP(dailyNumeric) : 'Sin tope'}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.1] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        dailyPct >= Number(alertAtPercent) ? 'bg-[#F5B73B]' : 'bg-[#B8F22C]'
                      }`}
                      style={{ width: `${dailyPct}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[#A0A4AD]">Mensual</span>
                    <span className="font-mono tabular-nums font-semibold text-white">
                      {formatCOP(activeSpend.monthly)} / {monthlyNumeric > 0 ? formatCOP(monthlyNumeric) : 'Sin tope'}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.1] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        monthlyPct >= Number(alertAtPercent) ? 'bg-[#F5B73B]' : 'bg-[#B8F22C]'
                      }`}
                      style={{ width: `${monthlyPct}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right: Limit Configuration Form */}
          {activeVehicle && (
            <form onSubmit={handleSave} className="lg:col-span-7 space-y-4">
              <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4 space-y-3.5">
                <label className="flex items-start justify-between gap-4 cursor-pointer">
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Activar control de gasto para {activeVehicle.plate}
                    </p>
                    <p className="text-xs text-[#A0A4AD] mt-0.5">
                      Supervisa cada paso en peaje contra los topes diarios, mensuales y por evento.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="mt-1 h-5 w-5 accent-[#B8F22C] shrink-0 cursor-pointer"
                  />
                </label>

                <div className="border-t border-white/[0.07] pt-3.5">
                  <label className="flex items-start justify-between gap-4 cursor-pointer">
                    <div>
                      <p className="text-sm font-semibold text-white inline-flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-[#F5B73B]" />
                        Bloquear pago automático si supera el límite
                      </p>
                      <p className="text-xs text-[#A0A4AD] mt-0.5">
                        Si lo desactivas, solo recibirás alertas preventivas sin frenar el paso.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={blockWhenExceeded}
                      onChange={(e) => setBlockWhenExceeded(e.target.checked)}
                      className="mt-1 h-5 w-5 accent-[#B8F22C] shrink-0 cursor-pointer"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="lim-daily" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                    Límite diario (COP)
                  </label>
                  <input
                    id="lim-daily"
                    type="number"
                    min={0}
                    max={20000000}
                    step={5000}
                    value={dailyLimit}
                    onChange={(e) => setDailyLimit(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="lim-monthly" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                    Límite mensual (COP)
                  </label>
                  <input
                    id="lim-monthly"
                    type="number"
                    min={0}
                    max={100000000}
                    step={10000}
                    value={monthlyLimit}
                    onChange={(e) => setMonthlyLimit(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="lim-passage" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                    Tope máximo por peaje (COP)
                  </label>
                  <input
                    id="lim-passage"
                    type="number"
                    min={0}
                    max={5000000}
                    step={1000}
                    value={perPassageMax}
                    onChange={(e) => setPerPassageMax(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono tabular-nums text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="lim-alert" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                    Alertar al alcanzar (% del límite)
                  </label>
                  <select
                    id="lim-alert"
                    value={alertAtPercent}
                    onChange={(e) => setAlertAtPercent(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input text-sm"
                  >
                    <option value="70">70% del cupo</option>
                    <option value="80">80% del cupo</option>
                    <option value="90">90% del cupo</option>
                    <option value="100">Solo al 100%</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="min-h-[46px] px-6 rounded-xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Guardando límites...' : `Guardar límites de ${activeVehicle.plate}`}
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
