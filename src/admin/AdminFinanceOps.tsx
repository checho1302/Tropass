import React, { useState } from 'react';
import {
  adminApiClient,
  type AdminAuditLogRow,
  type AdminFinancialRecordRow,
  type AdminProviderRow,
  type AdminReconciliationRow,
  type AdminRoleDef,
  type AdminSupportTicketRow,
} from '../services/api/adminClient';
import { formatCOP } from '../types/tropass';

// ============================================================================
// REVENUE, COMMISSIONS & COSTS MODULE
// ============================================================================
export function AdminFinanceSection({
  records,
  providers,
  canWrite,
  onReload,
  onToast,
  onError,
}: {
  records: AdminFinancialRecordRow[];
  providers: AdminProviderRow[];
  canWrite: boolean;
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [entryDate, setEntryDate] = useState('2026-12-22');
  const [direction, setDirection] = useState<'REVENUE' | 'COST'>('REVENUE');
  const [category, setCategory] = useState('TOLL_COMMISSION');
  const [providerId, setProviderId] = useState<string>('');
  const [grossVolumeCop, setGrossVolumeCop] = useState(12500000);
  const [amountCop, setAmountCop] = useState(312500);
  const [description, setDescription] = useState('Comisión liquidación diaria peajes IP/REV');
  const [submitting, setSubmitting] = useState(false);

  const totalRev = records
    .filter((r) => r.direction === 'REVENUE')
    .reduce((s, r) => s + r.amountCop, 0);
  const totalCost = records
    .filter((r) => r.direction === 'COST')
    .reduce((s, r) => s + r.amountCop, 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await adminApiClient.createFinanceRecord({
        entryDate,
        direction,
        category,
        providerId: providerId ? Number(providerId) : null,
        grossVolumeCop,
        amountCop,
        description,
      });
      onToast('Movimiento financiero registrado y consolidado en estadísticas.');
      await onReload();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo registrar el movimiento.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#1D1D1F]">
          Ingresos Propios, Comisiones y Costos
        </h1>
        <p className="text-xs text-[#6E6E73] mt-0.5">
          Registro contable de comisiones de peajes, tarifas de recarga, márgenes de TAG y costos
          operativos.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-white border border-black/[0.07] p-4">
          <p className="text-xs text-[#6E6E73]">Ingresos acumulados registrados</p>
          <p className="font-mono tabular-nums text-xl font-bold text-[#0A7A58] mt-1">
            {formatCOP(totalRev)}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-black/[0.07] p-4">
          <p className="text-xs text-[#6E6E73]">Costos acumulados registrados</p>
          <p className="font-mono tabular-nums text-xl font-bold text-[#1D1D1F] mt-1">
            {formatCOP(totalCost)}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-black/[0.07] p-4">
          <p className="text-xs text-[#6E6E73]">Resultado neto acumulado</p>
          <p className="font-mono tabular-nums text-xl font-bold text-[#1D1D1F] mt-1">
            {formatCOP(totalRev - totalCost)}
          </p>
        </div>
      </div>

      {canWrite && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-white border border-black/[0.07] p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Fecha</label>
            <input
              type="date"
              required
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Tipo</label>
            <select
              value={direction}
              onChange={(e) => {
                const next = e.target.value as 'REVENUE' | 'COST';
                setDirection(next);
                setCategory(next === 'REVENUE' ? 'TOLL_COMMISSION' : 'GATEWAY_COST');
              }}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs bg-white"
            >
              <option value="REVENUE">Ingreso / Comisión</option>
              <option value="COST">Costo Operativo</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Categoría</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs bg-white"
            >
              {direction === 'REVENUE' ? (
                <>
                  <option value="TOLL_COMMISSION">Comisión peajes IP/REV</option>
                  <option value="RECHARGE_FEE">Tarifa recarga</option>
                  <option value="TAG_MARGIN">Margen TAG RFID</option>
                  <option value="SUBSCRIPTION">Suscripción corporativa</option>
                </>
              ) : (
                <>
                  <option value="GATEWAY_COST">Costo pasarela pagos</option>
                  <option value="IPREV_CLEARING_COST">Clearing IP/REV</option>
                  <option value="TAG_PROCUREMENT_COST">Suministro TAG</option>
                  <option value="INFRA_COST">Infraestructura Cloud</option>
                  <option value="SUPPORT_OPS_COST">Operación soporte</option>
                </>
              )}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">
              Monto (COP)
            </label>
            <input
              type="number"
              min={1000}
              required
              value={amountCop}
              onChange={(e) => setAmountCop(Number(e.target.value) || 0)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] font-mono text-xs"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">
              Volumen base (COP)
            </label>
            <input
              type="number"
              min={0}
              value={grossVolumeCop}
              onChange={(e) => setGrossVolumeCop(Number(e.target.value) || 0)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] font-mono text-xs"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">
              Proveedor (opcional)
            </label>
            <select
              value={providerId}
              onChange={(e) => setProviderId(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs bg-white"
            >
              <option value="">Operación interna TroPass</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-5">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Concepto</label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs"
            />
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[38px] rounded-xl bg-[#0A7A58] text-white text-xs font-semibold hover:bg-[#086347] cursor-pointer"
            >
              {submitting ? 'Guardando...' : 'Registrar asiento'}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-2xl bg-white border border-black/[0.07] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-black/[0.06] bg-[#FAFAFB] text-[#6E6E73] text-left">
                <th className="py-3 px-4 font-semibold">Fecha / Ref.</th>
                <th className="py-3 px-3 font-semibold">Categoría / Concepto</th>
                <th className="py-3 px-3 font-semibold text-right">Volumen Base</th>
                <th className="py-3 px-4 font-semibold text-right">Ingreso / Costo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {records.map((r) => (
                <tr key={r.id} className="hover:bg-[#F5F5F7]/60">
                  <td className="py-2.5 px-4 font-mono">
                    <p className="font-semibold text-[#1D1D1F]">{r.entryDate}</p>
                    <p className="text-[11px] text-[#86868B]">{r.referenceCode}</p>
                  </td>
                  <td className="py-2.5 px-3">
                    <p className="font-medium text-[#1D1D1F]">{r.description}</p>
                    <p className="font-mono text-[11px] text-[#6E6E73]">
                      {r.category} · {r.providerName}
                    </p>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#6E6E73]">
                    {r.grossVolumeCop > 0 ? formatCOP(r.grossVolumeCop) : '—'}
                  </td>
                  <td
                    className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${
                      r.direction === 'REVENUE' ? 'text-[#0A7A58]' : 'text-[#1D1D1F]'
                    }`}
                  >
                    {r.direction === 'REVENUE' ? '+' : '-'}
                    {formatCOP(r.amountCop)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// RECONCILIATIONS MODULE
// ============================================================================
export function AdminReconciliationsSection({
  reconciliations,
  providers,
  canWrite,
  onReload,
  onToast,
  onError,
}: {
  reconciliations: AdminReconciliationRow[];
  providers: AdminProviderRow[];
  canWrite: boolean;
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [providerId, setProviderId] = useState<number>(providers[0]?.id || 1);
  const [periodStart, setPeriodStart] = useState('2026-12-15');
  const [periodEnd, setPeriodEnd] = useState('2026-12-22');
  const [expectedVol, setExpectedVol] = useState(32400000);
  const [reportedVol, setReportedVol] = useState(32400000);
  const [txCount, setTxCount] = useState(2410);
  const [notes, setNotes] = useState('Cruce archivo operador vs libro contable TroPass.');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiClient.createReconciliation({
        providerId: providerId || providers[0]?.id,
        periodStart,
        periodEnd,
        expectedVolumeCop: expectedVol,
        reportedVolumeCop: reportedVol,
        transactionCount: txCount,
        notes,
      });
      onToast('Lote de conciliación creado y validado.');
      await onReload();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error creando conciliación.');
    }
  };

  const handleStatus = async (
    id: number,
    status: 'MATCHED' | 'SETTLED' | 'DISCREPANCY'
  ) => {
    try {
      await adminApiClient.updateReconciliation(id, { status });
      onToast(`Lote marcado como ${status}.`);
      await onReload();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo actualizar el lote.');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#1D1D1F]">Conciliaciones</h1>
        <p className="text-xs text-[#6E6E73] mt-0.5">
          Cruce financiero con operadores IP/REV, pasarelas de recarga y aliados, cálculo de
          comisión y dispersión neta.
        </p>
      </div>

      {canWrite && providers.length > 0 && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl bg-white border border-black/[0.07] p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Proveedor</label>
            <select
              value={providerId || providers[0]?.id}
              onChange={(e) => setProviderId(Number(e.target.value))}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs bg-white"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({(p.commissionRateBps / 100).toFixed(2)}%)
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Inicio</label>
            <input
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="w-full min-h-[38px] px-2 rounded-xl border border-black/[0.12] font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Fin</label>
            <input
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="w-full min-h-[38px] px-2 rounded-xl border border-black/[0.12] font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">
              Volumen TroPass
            </label>
            <input
              type="number"
              value={expectedVol}
              onChange={(e) => setExpectedVol(Number(e.target.value) || 0)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">
              Volumen Proveedor
            </label>
            <input
              type="number"
              value={reportedVol}
              onChange={(e) => setReportedVol(Number(e.target.value) || 0)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">
              # Operaciones
            </label>
            <input
              type="number"
              value={txCount}
              onChange={(e) => setTxCount(Number(e.target.value) || 0)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] font-mono text-xs"
            />
          </div>
          <div className="md:col-span-7">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Notas</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs"
            />
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              className="w-full min-h-[38px] rounded-xl bg-[#1D1D1F] text-white text-xs font-semibold cursor-pointer"
            >
              Crear lote conciliación
            </button>
          </div>
        </form>
      )}

      <div className="rounded-2xl bg-white border border-black/[0.07] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-black/[0.06] bg-[#FAFAFB] text-[#6E6E73] text-left">
                <th className="py-3 px-4 font-semibold">Lote / Proveedor</th>
                <th className="py-3 px-3 font-semibold text-right">Esperado / Reportado</th>
                <th className="py-3 px-3 font-semibold text-right">Diferencia</th>
                <th className="py-3 px-3 font-semibold text-right">Comisión TroPass</th>
                <th className="py-3 px-3 font-semibold text-right">Neto Dispersión</th>
                <th className="py-3 px-4 font-semibold text-right">Estado / Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {reconciliations.map((rec) => (
                <tr key={rec.id} className="hover:bg-[#F5F5F7]/60">
                  <td className="py-3 px-4">
                    <p className="font-mono font-semibold text-[#1D1D1F]">{rec.batchCode}</p>
                    <p className="text-[#6E6E73]">
                      {rec.providerName} · {rec.periodStart} a {rec.periodEnd}
                    </p>
                    {rec.notes && <p className="text-[11px] text-[#86868B] mt-0.5">{rec.notes}</p>}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    <p className="text-[#1D1D1F]">{formatCOP(rec.expectedVolumeCop)}</p>
                    <p className="text-[11px] text-[#6E6E73]">{formatCOP(rec.reportedVolumeCop)}</p>
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-mono tabular-nums font-semibold ${
                      rec.discrepancyCop > 0 ? 'text-amber-700' : 'text-[#0A7A58]'
                    }`}
                  >
                    {formatCOP(rec.discrepancyCop)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#0A7A58]">
                    {formatCOP(rec.commissionCop)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#1D1D1F]">
                    {formatCOP(rec.netSettlementCop)}
                  </td>
                  <td className="py-3 px-4 text-right space-y-1.5">
                    <p
                      className={`font-mono text-[11px] font-bold ${
                        rec.status === 'SETTLED' || rec.status === 'MATCHED'
                          ? 'text-[#0A7A58]'
                          : rec.status === 'DISCREPANCY'
                          ? 'text-amber-700'
                          : 'text-[#6E6E73]'
                      }`}
                    >
                      {rec.status}
                    </p>
                    {canWrite && rec.status !== 'SETTLED' && (
                      <div className="flex justify-end gap-1.5">
                        {rec.status !== 'MATCHED' && (
                          <button
                            type="button"
                            onClick={() => void handleStatus(rec.id, 'MATCHED')}
                            className="px-2 py-1 rounded-lg bg-[#F5F5F7] hover:bg-[#ECECEF] text-[11px] font-semibold text-[#1D1D1F] cursor-pointer"
                          >
                            Conciliar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleStatus(rec.id, 'SETTLED')}
                          className="px-2 py-1 rounded-lg bg-[#0A7A58] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Liquidar
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PROVIDERS MODULE
// ============================================================================
export function AdminProvidersSection({
  providers,
  canWrite,
  onReload,
  onToast,
  onError,
}: {
  providers: AdminProviderRow[];
  canWrite: boolean;
  onReload: () => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [code, setCode] = useState('PRV-IPREV-NUEVO');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AdminProviderRow['category']>('TOLL_OPERATOR');
  const [nit, setNit] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [commissionBps, setCommissionBps] = useState(245);
  const [cycleDays, setCycleDays] = useState(2);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiClient.createProvider({
        code,
        name,
        category,
        nit,
        contactEmail,
        commissionRateBps: commissionBps,
        settlementCycleDays: cycleDays,
        monthlyFixedCostCop: 0,
      });
      setName('');
      setNit('');
      setContactEmail('');
      onToast('Proveedor registrado correctamente.');
      await onReload();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error registrando proveedor.');
    }
  };

  const handleToggleStatus = async (p: AdminProviderRow) => {
    try {
      await adminApiClient.updateProvider(p.id, {
        status: p.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE',
      });
      onToast(`Estado de ${p.name} actualizado.`);
      await onReload();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error actualizando proveedor.');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#1D1D1F]">Proveedores y Aliados</h1>
        <p className="text-xs text-[#6E6E73] mt-0.5">
          Operadores IP/REV, suministradores de TAG RFID, pasarelas de pago y aliados de movilidad.
        </p>
      </div>

      {canWrite && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl bg-white border border-black/[0.07] p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Código</label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] font-mono text-xs"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Razón social</label>
            <input
              type="text"
              required
              placeholder="Ej. Concesión Pacífico Tres"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Tipo</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as AdminProviderRow['category'])}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs bg-white"
            >
              <option value="TOLL_OPERATOR">Operador Peajes</option>
              <option value="TAG_SUPPLIER">Proveedor TAG</option>
              <option value="PAYMENT_GATEWAY">Pasarela Pagos</option>
              <option value="PARTNER_MOBILITY">Aliado Movilidad</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Correo</label>
            <input
              type="email"
              required
              placeholder="contacto@empresa.co"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs"
            />
          </div>
          <div className="md:col-span-1">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Bps</label>
            <input
              type="number"
              min={0}
              max={2500}
              value={commissionBps}
              onChange={(e) => setCommissionBps(Number(e.target.value) || 0)}
              className="w-full min-h-[38px] px-2 rounded-xl border border-black/[0.12] font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full min-h-[38px] rounded-xl bg-[#1D1D1F] text-white text-xs font-semibold cursor-pointer"
            >
              Agregar proveedor
            </button>
          </div>
        </form>
      )}

      <div className="rounded-2xl bg-white border border-black/[0.07] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-black/[0.06] bg-[#FAFAFB] text-[#6E6E73] text-left">
                <th className="py-3 px-4 font-semibold">Proveedor / NIT</th>
                <th className="py-3 px-3 font-semibold">Categoría</th>
                <th className="py-3 px-3 font-semibold text-right">Comisión</th>
                <th className="py-3 px-3 font-semibold text-right">Ciclo</th>
                <th className="py-3 px-3 font-semibold text-right">Costo Fijo Mes</th>
                <th className="py-3 px-4 font-semibold text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {providers.map((p) => (
                <tr key={p.id} className="hover:bg-[#F5F5F7]/60">
                  <td className="py-3 px-4">
                    <p className="font-semibold text-[#1D1D1F]">{p.name}</p>
                    <p className="font-mono text-[11px] text-[#6E6E73]">
                      {p.code} {p.nit ? `· NIT ${p.nit}` : ''} · {p.contactEmail}
                    </p>
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] text-[#6E6E73]">{p.category}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#0A7A58]">
                    {(p.commissionRateBps / 100).toFixed(2)}%
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#1D1D1F]">
                    T+{p.settlementCycleDays}d
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#1D1D1F]">
                    {formatCOP(p.monthlyFixedCostCop)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {canWrite ? (
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(p)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          p.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-[#0A7A58]'
                            : 'bg-[#F5F5F7] text-[#6E6E73]'
                        }`}
                      >
                        {p.status === 'ACTIVE' ? 'Activo · Pausar' : 'Pausado · Activar'}
                      </button>
                    ) : (
                      <span className="font-mono text-[11px] font-semibold text-[#0A7A58]">
                        {p.status}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// SUPPORT TICKETS MODULE
// ============================================================================
export function AdminSupportSection({
  tickets,
  canWrite,
  onReload,
  onToast,
  onError,
}: {
  tickets: AdminSupportTicketRow[];
  canWrite: boolean;
  onReload: (status?: string) => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [userEmail, setUserEmail] = useState('');
  const [plate, setPlate] = useState('');
  const [category, setCategory] = useState('TAG_ACTIVATION');
  const [priority, setPriority] = useState<AdminSupportTicketRow['priority']>('HIGH');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [notesDraft, setNotesDraft] = useState<Record<number, string>>({});

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiClient.createSupportTicket({
        userEmail,
        plate,
        category,
        priority,
        subject,
        description,
      });
      setUserEmail('');
      setPlate('');
      setSubject('');
      setDescription('');
      onToast('Solicitud de soporte registrada.');
      await onReload(statusFilter);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error creando solicitud.');
    }
  };

  const handleUpdate = async (
    ticket: AdminSupportTicketRow,
    nextStatus: AdminSupportTicketRow['status']
  ) => {
    try {
      await adminApiClient.updateSupportTicket(ticket.id, {
        status: nextStatus,
        resolutionNotes:
          notesDraft[ticket.id] !== undefined ? notesDraft[ticket.id] : ticket.resolutionNotes,
      });
      onToast(`Ticket ${ticket.ticketCode} actualizado a ${nextStatus}.`);
      await onReload(statusFilter);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error actualizando ticket.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#1D1D1F]">Solicitudes de Soporte</h1>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            Atención de disputas de peajes, activación de TAG RFID, recargas y beneficios aliados.
          </p>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            void onReload(e.target.value);
          }}
          className="min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.1] text-xs self-start sm:self-auto"
        >
          <option value="ALL">Todos los estados</option>
          <option value="OPEN">Abiertos</option>
          <option value="IN_PROGRESS">En gestión</option>
          <option value="WAITING_USER">Esperando usuario</option>
          <option value="RESOLVED">Resueltos</option>
          <option value="CLOSED">Cerrados</option>
        </select>
      </div>

      {canWrite && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl bg-white border border-black/[0.07] p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">
              Correo del usuario
            </label>
            <input
              type="email"
              required
              placeholder="usuario@ejemplo.co"
              value={userEmail}
              onChange={(e) => setUserEmail(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Placa</label>
            <input
              type="text"
              maxLength={6}
              placeholder="ABC123"
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] font-mono text-xs uppercase"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Categoría</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs bg-white"
            >
              <option value="TAG_ACTIVATION">Activación TAG RFID</option>
              <option value="DISPUTED_TOLL">Disputa de peaje</option>
              <option value="RECHARGE_ISSUE">Incidencia recarga</option>
              <option value="ACCOUNT_ACCESS">Acceso cuenta</option>
              <option value="PARTNER_BENEFIT">Beneficio No Me Lavo</option>
              <option value="OTHER">Otro</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#1D1D1F] mb-1">Prioridad</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as AdminSupportTicketRow['priority'])}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs bg-white"
            >
              <option value="LOW">Baja</option>
              <option value="MEDIUM">Media</option>
              <option value="HIGH">Alta</option>
              <option value="URGENT">Urgente</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full min-h-[38px] rounded-xl bg-[#0A7A58] text-white text-xs font-semibold cursor-pointer"
            >
              Crear ticket
            </button>
          </div>
          <div className="md:col-span-5">
            <input
              type="text"
              required
              placeholder="Asunto de la solicitud..."
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs"
            />
          </div>
          <div className="md:col-span-7">
            <input
              type="text"
              required
              placeholder="Descripción detallada del caso..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-xl border border-black/[0.12] text-xs"
            />
          </div>
        </form>
      )}

      <div className="divide-y divide-black/[0.06] rounded-2xl bg-white border border-black/[0.07]">
        {tickets.map((t) => (
          <div key={t.id} className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-bold text-[#1D1D1F]">{t.ticketCode}</span>
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      t.priority === 'URGENT' || t.priority === 'HIGH'
                        ? 'text-red-700'
                        : 'text-[#6E6E73]'
                    }`}
                  >
                    · {t.priority}
                  </span>
                  <span className="text-[#6E6E73]">· {t.category}</span>
                  {t.plate && <span className="font-mono text-[#0A7A58]">· {t.plate}</span>}
                </div>
                <p className="text-sm font-semibold text-[#1D1D1F] mt-1">{t.subject}</p>
                <p className="text-xs text-[#6E6E73] mt-0.5">{t.description}</p>
                <p className="text-[11px] font-mono text-[#86868B] mt-1">
                  Usuario: {t.userEmail} · Asignado: {t.assignedToEmail || 'Sin asignar'}
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-[#0A7A58] shrink-0">
                {t.status}
              </span>
            </div>

            {canWrite && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-black/[0.05]">
                <input
                  type="text"
                  value={notesDraft[t.id] !== undefined ? notesDraft[t.id] : t.resolutionNotes}
                  onChange={(e) =>
                    setNotesDraft((prev) => ({ ...prev, [t.id]: e.target.value }))
                  }
                  placeholder="Agregar nota de gestión o resolución..."
                  className="flex-1 min-h-[34px] px-3 rounded-xl border border-black/[0.1] text-xs"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleUpdate(t, 'IN_PROGRESS')}
                    className="min-h-[34px] px-3 rounded-xl bg-[#F5F5F7] hover:bg-[#ECECEF] text-xs font-semibold text-[#1D1D1F] cursor-pointer"
                  >
                    En gestión
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleUpdate(t, 'RESOLVED')}
                    className="min-h-[34px] px-3 rounded-xl bg-[#0A7A58] text-white text-xs font-semibold cursor-pointer"
                  >
                    Resolver
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// ROLES MATRIX & AUDIT LOGS MODULE
// ============================================================================
export function AdminAuditRolesSection({
  roleMatrix,
  auditLogs,
  onReloadAudit,
}: {
  roleMatrix: AdminRoleDef[];
  auditLogs: AdminAuditLogRow[];
  onReloadAudit: (q?: string) => Promise<void>;
}) {
  const [search, setSearch] = useState('');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#1D1D1F]">
          Permisos Administrativos por Roles y Auditoría
        </h1>
        <p className="text-xs text-[#6E6E73] mt-0.5">
          Matriz de control de acceso basado en roles (RBAC) aplicada en servidor y registro
          inmutable de cada acción.
        </p>
      </div>

      {/* RBAC Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {roleMatrix.map((role) => (
          <div key={role.role} className="rounded-2xl bg-white border border-black/[0.07] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-[#1D1D1F]">{role.label}</p>
              <span className="font-mono text-[11px] font-semibold text-[#0A7A58]">
                {role.permissions.length} permisos
              </span>
            </div>
            <p className="text-xs text-[#6E6E73]">{role.description}</p>
            <p className="font-mono text-[10px] text-[#86868B] leading-relaxed">
              {role.permissions.join(' · ')}
            </p>
          </div>
        ))}
      </div>

      {/* Immutable Audit Trail */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[#1D1D1F]">
            Registro de Auditoría ({auditLogs.length})
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onReloadAudit(search);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar acción, actor o recurso..."
              className="min-h-[36px] px-3 rounded-xl bg-white border border-black/[0.1] text-xs w-60"
            />
            <button
              type="submit"
              className="min-h-[36px] px-3.5 rounded-xl bg-[#1D1D1F] text-white text-xs font-semibold cursor-pointer"
            >
              Buscar
            </button>
          </form>
        </div>

        <div className="rounded-2xl bg-white border border-black/[0.07] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-black/[0.06] bg-[#FAFAFB] text-[#6E6E73] text-left">
                  <th className="py-2.5 px-4 font-semibold">Fecha</th>
                  <th className="py-2.5 px-3 font-semibold">Actor</th>
                  <th className="py-2.5 px-3 font-semibold">Acción / Ruta</th>
                  <th className="py-2.5 px-3 font-semibold">Recurso</th>
                  <th className="py-2.5 px-4 font-semibold text-right">HTTP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05] font-mono text-[11px]">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F5F5F7]/60">
                    <td className="py-2.5 px-4 text-[#6E6E73] whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('es-CO', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="py-2.5 px-3 text-[#1D1D1F]">{log.actorLabel}</td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-[#1D1D1F]">{log.action}</p>
                      <p className="text-[#86868B]">
                        {log.httpMethod} {log.path}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-[#6E6E73]">
                      {log.resourceType}
                      {log.resourceId ? `#${log.resourceId}` : ''}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-semibold ${
                        log.statusCode < 400 ? 'text-[#0A7A58]' : 'text-red-700'
                      }`}
                    >
                      {log.statusCode}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
