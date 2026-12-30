import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AdminAnalyticsResponse, AdminGranularity } from '../services/api/adminClient';
import { formatCOP } from '../types/tropass';

const CATEGORY_LABELS: Record<string, string> = {
  TOLL_COMMISSION: 'Comisiones por peajes IP/REV',
  RECHARGE_FEE: 'Tarifas de recarga billetera',
  TAG_MARGIN: 'Margen emisión/activación TAG',
  SUBSCRIPTION: 'Planes corporativos y flotas',
  GATEWAY_COST: 'Costos pasarela de pagos',
  IPREV_CLEARING_COST: 'Clearing e interoperabilidad IP/REV',
  TAG_PROCUREMENT_COST: 'Suministro y logística TAG RFID',
  INFRA_COST: 'Infraestructura cloud y seguridad',
  SUPPORT_OPS_COST: 'Operación de soporte y conciliación',
};

function compactCop(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(value / 1_000).toFixed(0)}k`;
  return `$${value}`;
}

interface AdminOverviewSectionProps {
  analytics: AdminAnalyticsResponse | null;
  granularity: AdminGranularity;
  loading: boolean;
  onChangeGranularity: (g: AdminGranularity) => void;
}

export function AdminOverviewSection({
  analytics,
  granularity,
  loading,
  onChangeGranularity,
}: AdminOverviewSectionProps) {
  const kpis = analytics?.kpis;
  const series = analytics?.series ?? [];

  return (
    <div className="space-y-6">
      {/* Header + Granularity Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-[28px] font-bold text-[#1D1D1F] tracking-tight">
            Resumen Ejecutivo y Rentabilidad
          </h1>
          <p className="text-xs sm:text-sm text-[#6E6E73] mt-0.5">
            Consolidado en tiempo real de usuarios activos, volumen transado, ingresos propios,
            costos y utilidad neta en COP.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Periodicidad de estadísticas"
          className="inline-flex items-center bg-white border border-black/[0.08] p-1 rounded-xl self-start sm:self-auto"
        >
          {(
            [
              { id: 'daily', label: 'Diario' },
              { id: 'monthly', label: 'Mensual' },
              { id: 'annual', label: 'Anual' },
            ] as const
          ).map((item) => {
            const active = granularity === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeGranularity(item.id)}
                className={`min-h-[34px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active ? 'bg-[#1D1D1F] text-white' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Strip — Single-elevation flat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-white border border-black/[0.07] p-5">
          <p className="text-xs font-medium text-[#6E6E73]">Usuarios activos del periodo</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#1D1D1F] mt-1.5">
            {loading && !kpis ? '—' : (kpis?.activeUsers ?? 0).toLocaleString('es-CO')}
          </p>
          <p className="text-xs text-[#6E6E73] mt-1.5 font-mono tabular-nums">
            {kpis?.registeredUsers ?? 0} registrados · {kpis?.activeVehicles ?? 0} vehículos ·{' '}
            {kpis?.linkedTags ?? 0} TAG vinculados
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-black/[0.07] p-5">
          <p className="text-xs font-medium text-[#6E6E73]">Volumen transado (TPV)</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#1D1D1F] mt-1.5">
            {loading && !kpis ? '—' : formatCOP(kpis?.transactedVolumeCop ?? 0)}
          </p>
          <p className="text-xs text-[#6E6E73] mt-1.5 font-mono tabular-nums">
            {(kpis?.totalTransactions ?? 0).toLocaleString('es-CO')} operaciones procesadas
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-black/[0.07] p-5">
          <p className="text-xs font-medium text-[#6E6E73]">Ingresos propios TroPass</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#0A7A58] mt-1.5">
            {loading && !kpis ? '—' : formatCOP(kpis?.ownRevenueCop ?? 0)}
          </p>
          <p className="text-xs text-[#6E6E73] mt-1.5 font-mono tabular-nums">
            Take rate {kpis?.takeRatePct ?? 0}% · Comisiones {formatCOP(kpis?.commissionsCop ?? 0)}
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-black/[0.07] p-5">
          <p className="text-xs font-medium text-[#6E6E73]">Costos operativos y pasarela</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#1D1D1F] mt-1.5">
            {loading && !kpis ? '—' : formatCOP(kpis?.totalCostsCop ?? 0)}
          </p>
          <p className="text-xs text-[#6E6E73] mt-1.5">
            Pasarela, clearing IP/REV, suministro TAG, cloud y soporte
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-black/[0.07] p-5">
          <p className="text-xs font-medium text-[#6E6E73]">Rentabilidad neta</p>
          <p
            className={`font-mono tabular-nums text-2xl font-bold mt-1.5 ${
              (kpis?.netProfitCop ?? 0) >= 0 ? 'text-[#0A7A58]' : 'text-red-700'
            }`}
          >
            {loading && !kpis ? '—' : formatCOP(kpis?.netProfitCop ?? 0)}
          </p>
          <p className="text-xs text-[#6E6E73] mt-1.5 font-mono tabular-nums">
            Margen neto {kpis?.profitMarginPct ?? 0}% sobre ingresos propios
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-black/[0.07] p-5">
          <p className="text-xs font-medium text-[#6E6E73]">Control operativo pendiente</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#1D1D1F] mt-1.5">
            {loading && !kpis
              ? '—'
              : (kpis?.pendingReconciliations ?? 0) + (kpis?.openSupportTickets ?? 0)}
          </p>
          <p className="text-xs text-[#6E6E73] mt-1.5 font-mono tabular-nums">
            {kpis?.pendingReconciliations ?? 0} conciliaciones por revisar ·{' '}
            {kpis?.openSupportTickets ?? 0} tickets soporte abiertos
          </p>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-white border border-black/[0.07] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-sm font-bold text-[#1D1D1F]">
                Volumen Transado ({granularity === 'daily' ? 'Diario' : granularity === 'monthly' ? 'Mensual' : 'Anual'})
              </h2>
              <p className="text-xs text-[#6E6E73]">Evolución del valor total procesado en COP</p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="tpVolGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0A7A58" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#0A7A58" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#ECECEF" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6E6E73' }} axisLine={false} tickLine={false} />
                <YAxis
                  tickFormatter={compactCop}
                  tick={{ fontSize: 11, fill: '#6E6E73' }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  formatter={(value) => formatCOP(Number(value) || 0)}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid rgba(0,0,0,0.08)',
                    fontSize: '12px',
                    fontFamily: 'monospace',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="volumeCop"
                  name="Volumen transado"
                  stroke="#0A7A58"
                  strokeWidth={2}
                  fill="url(#tpVolGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-black/[0.07] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-sm font-bold text-[#1D1D1F]">
                Ingresos Propios, Costos y Rentabilidad
              </h2>
              <p className="text-xs text-[#6E6E73]">
                Comparativa financiera de margen por periodo en COP
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#ECECEF" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6E6E73' }} axisLine={false} tickLine={false} />
                <YAxis
                  tickFormatter={compactCop}
                  tick={{ fontSize: 11, fill: '#6E6E73' }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  formatter={(value) => formatCOP(Number(value) || 0)}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid rgba(0,0,0,0.08)',
                    fontSize: '12px',
                    fontFamily: 'monospace',
                  }}
                />
                <Bar dataKey="revenueCop" name="Ingresos propios" fill="#0A7A58" radius={[4, 4, 0, 0]} />
                <Bar dataKey="costsCop" name="Costos" fill="#9CA3AF" radius={[4, 4, 0, 0]} />
                <Bar dataKey="profitCop" name="Rentabilidad neta" fill="#1D1D1F" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Period Performance Table + Revenue/Cost Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rounded-2xl bg-white border border-black/[0.07] overflow-hidden">
          <div className="px-5 py-4 border-b border-black/[0.06]">
            <h2 className="font-display text-sm font-bold text-[#1D1D1F]">
              Desglose por periodo ({series.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-black/[0.06] text-[#6E6E73] text-left bg-[#FAFAFB]">
                  <th className="py-2.5 px-4 font-semibold">Periodo</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Usuarios</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Volumen</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Ingresos</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Costos</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Utilidad / %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05] font-mono tabular-nums">
                {series.map((row) => (
                  <tr key={row.periodKey} className="hover:bg-[#F5F5F7]/70">
                    <td className="py-2.5 px-4 font-sans font-semibold text-[#1D1D1F]">
                      {row.label}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[#1D1D1F]">
                      {row.activeUsers.toLocaleString('es-CO')}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[#1D1D1F]">
                      {formatCOP(row.volumeCop)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[#0A7A58] font-semibold">
                      {formatCOP(row.revenueCop)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[#6E6E73]">
                      {formatCOP(row.costsCop)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold text-[#1D1D1F]">
                      {formatCOP(row.profitCop)}{' '}
                      <span className="text-[#0A7A58]">({row.marginPct}%)</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5 rounded-2xl bg-white border border-black/[0.07] p-5 space-y-5">
          <div>
            <h3 className="font-display text-sm font-bold text-[#1D1D1F] mb-3">
              Fuentes de ingresos propios
            </h3>
            <div className="space-y-2.5">
              {(analytics?.revenueBreakdown ?? []).map((item) => (
                <div key={item.category} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#6E6E73]">
                    {CATEGORY_LABELS[item.category] || item.category}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#0A7A58]">
                    {formatCOP(item.amountCop)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-black/[0.06] pt-4">
            <h3 className="font-display text-sm font-bold text-[#1D1D1F] mb-3">
              Estructura de costos
            </h3>
            <div className="space-y-2.5">
              {(analytics?.costBreakdown ?? []).map((item) => (
                <div key={item.category} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#6E6E73]">
                    {CATEGORY_LABELS[item.category] || item.category}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#1D1D1F]">
                    {formatCOP(item.amountCop)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
