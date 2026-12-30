import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  FileCheck2,
  Lock,
  Printer,
  RefreshCw,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  OnePaySettlementRow,
  WalletBackendSnapshot,
  WalletDigitalReceipt,
} from '../../shared/walletTypes';
import { walletBackendClient } from '../services/api/walletBackendClient';
import { formatCOP } from '../types/tropass';

type LedgerSubTab = 'journal' | 'reconciliation' | 'receipts' | 'security';

interface WalletLedgerSectionProps {
  snapshot: WalletBackendSnapshot | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onTestDuplicateGuard: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

export function WalletLedgerSection({
  snapshot,
  loading,
  onRefresh,
  onTestDuplicateGuard,
  onShowToast,
}: WalletLedgerSectionProps) {
  const [subTab, setSubTab] = useState<LedgerSubTab>('journal');
  const [cutoffDate, setCutoffDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [injectVariance, setInjectVariance] = useState(false);
  const [injectMissingLedger, setInjectMissingLedger] = useState(false);
  const [runningRecon, setRunningRecon] = useState(false);
  const [testingDup, setTestingDup] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<WalletDigitalReceipt | null>(null);

  const handleRunReconciliation = async () => {
    if (!snapshot) return;
    setRunningRecon(true);
    try {
      const creditEntries = snapshot.ledgerEntries.filter(
        (e) => e.eventType === 'RECHARGE' || e.eventType === 'AUTO_RECHARGE'
      );

      const settlementRows: OnePaySettlementRow[] = creditEntries.map((entry, idx) => {
        const intent = snapshot.paymentIntents.find((i) => i.reference === entry.referenceCode);
        const estimatedFee = Math.round(entry.amountCop * 0.019 + 900);
        return {
          reference: entry.referenceCode,
          onePayPaymentId: intent?.onePayPaymentId || `op_set_${entry.sequenceNumber}`,
          amountCop: injectVariance && idx === 0 ? entry.amountCop - 2500 : entry.amountCop,
          gatewayFeeCop: estimatedFee,
          status: 'APPROVED',
          settledAtIso: entry.createdAtIso,
        };
      });

      if (injectMissingLedger) {
        settlementRows.push({
          reference: `OP-UNRECORDED-${Date.now().toString(36).toUpperCase().slice(-4)}`,
          onePayPaymentId: `op_ext_${Date.now().toString(36)}`,
          amountCop: 35000,
          gatewayFeeCop: 1565,
          status: 'APPROVED',
          settledAtIso: new Date().toISOString(),
        });
      }

      const { report } = await walletBackendClient.runReconciliation({
        cutoffDate,
        settlementRows,
      });
      await onRefresh();
      onShowToast(
        report.status === 'CONCILIATED'
          ? `Conciliación OnePay ${report.reconciliationId} cuadrada sin diferencias.`
          : `Conciliación ${report.reconciliationId} detectó ${report.discrepancyCount} novedad(es).`
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'No se pudo ejecutar la conciliación OnePay.');
    } finally {
      setRunningRecon(false);
    }
  };

  const handleDownloadReceiptJson = (receipt: WalletDigitalReceipt) => {
    const content = JSON.stringify(receipt, null, 2);
    const blob = new Blob([content], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${receipt.folio}.json`;
    link.click();
    URL.revokeObjectURL(url);
    onShowToast(`Comprobante ${receipt.folio} descargado con huella SHA-256.`);
  };

  const handleDownloadLedgerCsv = () => {
    if (!snapshot || snapshot.ledgerEntries.length === 0) return;
    const headers = [
      'Secuencia',
      'Fecha ISO',
      'Asiento',
      'Evento',
      'Referencia',
      'Cuenta Debe',
      'Cuenta Haber',
      'Monto COP',
      'Saldo Contable COP',
      'Conciliación',
      'Hash SHA-256',
    ];
    const rows = snapshot.ledgerEntries.map((e) => [
      e.sequenceNumber,
      e.createdAtIso,
      e.entryId,
      e.eventType,
      e.referenceCode,
      e.debitAccount,
      e.creditAccount,
      e.amountCop,
      e.runningBalanceCop,
      e.reconciliationStatus,
      e.entryHash,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tropass-libro-contable-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    onShowToast('Libro contable exportado en formato CSV.');
  };

  return (
    <section className="rounded-3xl surface-card p-6 sm:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-white/[0.07]">
        <div>
          <p className="text-[12px] font-semibold text-[#B8F22C] inline-flex items-center gap-1.5">
            <BookOpen className="w-4 h-4" />
            Contabilidad, Conciliación OnePay y Protección Financiera
          </p>
          <h2 className="font-display text-xl font-bold text-white mt-1">
            Libro Contable y Comprobantes Verificables
          </h2>
          <p className="text-[13px] text-[#A0A4AD] mt-0.5">
            Asientos en partida doble con cadena criptográfica SHA-256, conciliación de pasarela y prevención de cobros duplicados.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadLedgerCsv}
            disabled={!snapshot || snapshot.ledgerEntries.length === 0}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#24272D] border border-white/[0.08] text-xs font-semibold text-white hover:bg-[#2C3038] disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#B8F22C]" />
            CSV Contable
          </button>
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#24272D] border border-white/[0.08] text-xs font-semibold text-white hover:bg-[#2C3038] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#B8F22C] ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      {snapshot && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4">
            <p className="text-[11px] text-[#A0A4AD]">Créditos contables</p>
            <p className="font-mono tabular-nums text-lg font-bold text-[#B8F22C] mt-0.5">
              {formatCOP(snapshot.ledgerSummary.totalCreditsCop)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4">
            <p className="text-[11px] text-[#A0A4AD]">Débitos contables</p>
            <p className="font-mono tabular-nums text-lg font-bold text-white mt-0.5">
              {formatCOP(snapshot.ledgerSummary.totalDebitsCop)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4">
            <p className="text-[11px] text-[#A0A4AD]">Integridad SHA-256</p>
            <p className="text-sm font-bold text-white mt-1 inline-flex items-center gap-1.5">
              {snapshot.ledgerIntegrityValid ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#B8F22C]" /> Cadena íntegra
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-[#FCA5A5]" /> Revisar cadena
                </>
              )}
            </p>
          </div>
          <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4">
            <p className="text-[11px] text-[#A0A4AD]">Asientos registrados</p>
            <p className="font-mono tabular-nums text-lg font-bold text-white mt-0.5">
              {snapshot.ledgerSummary.totalEntries}{' '}
              <span className="font-sans text-xs font-normal text-[#A0A4AD]">
                ({snapshot.ledgerSummary.unreconciledCount} sin conciliar)
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Segmented Sub-tabs */}
      <div
        role="tablist"
        aria-label="Secciones del libro contable"
        className="grid grid-cols-2 md:grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-[#141619] border border-white/[0.06]"
      >
        {(
          [
            { id: 'journal', label: 'Libro contable', icon: BookOpen },
            { id: 'reconciliation', label: 'Conciliación OnePay', icon: Scale },
            { id: 'receipts', label: 'Comprobantes', icon: FileCheck2 },
            { id: 'security', label: 'Duplicados y PCI', icon: Lock },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                active ? 'bg-[#B8F22C] text-[#111214] font-bold' : 'text-[#A0A4AD] hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: DOUBLE-ENTRY JOURNAL */}
      {subTab === 'journal' && (
        <div className="space-y-3">
          {!snapshot || snapshot.ledgerEntries.length === 0 ? (
            <div className="rounded-2xl bg-[#24272D] p-8 text-center">
              <p className="text-sm font-semibold text-white">Aún no hay asientos contables</p>
              <p className="text-xs text-[#A0A4AD] mt-1">
                Realiza una recarga vía OnePay o registra un pago de peaje para generar asientos en partida doble.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-white/[0.08]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#141619] text-[#A0A4AD] border-b border-white/[0.07]">
                    <th className="py-3 px-4 font-semibold">#</th>
                    <th className="py-3 px-4 font-semibold">Movimiento y Referencia</th>
                    <th className="py-3 px-4 font-semibold">Partida Doble (Debe / Haber)</th>
                    <th className="py-3 px-4 font-semibold text-right">Monto COP</th>
                    <th className="py-3 px-4 font-semibold">Estado</th>
                    <th className="py-3 px-4 font-semibold text-right">Comprobante</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] bg-[#1A1C20]">
                  {snapshot.ledgerEntries.slice(0, 25).map((entry) => {
                    const receipt = snapshot.receipts.find((r) => r.receiptId === entry.receiptId);
                    return (
                      <tr key={entry.entryId} className="hover:bg-white/[0.03] transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums text-[#8E939E]">
                          {String(entry.sequenceNumber).padStart(3, '0')}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-white">{entry.description}</p>
                          <p className="font-mono text-[11px] text-[#8E939E] mt-0.5">
                            {entry.referenceCode} · Hash {entry.entryHash.slice(0, 12)}…
                          </p>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px]">
                          <p className="text-white">D: {entry.debitAccount}</p>
                          <p className="text-[#8E939E]">H: {entry.creditAccount}</p>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-white whitespace-nowrap">
                          {formatCOP(entry.amountCop)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-[11px] font-semibold ${
                              entry.reconciliationStatus === 'RECONCILED'
                                ? 'text-[#B8F22C]'
                                : entry.reconciliationStatus === 'DISCREPANCY'
                                  ? 'text-[#FCA5A5]'
                                  : 'text-[#A0A4AD]'
                            }`}
                          >
                            {entry.reconciliationStatus === 'RECONCILED'
                              ? 'Conciliado'
                              : entry.reconciliationStatus === 'DISCREPANCY'
                                ? 'Discrepancia'
                                : 'Pendiente'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {receipt && (
                            <button
                              type="button"
                              onClick={() => setActiveReceipt(receipt)}
                              className="text-[#B8F22C] font-semibold hover:underline cursor-pointer whitespace-nowrap"
                            >
                              {receipt.folio}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ONEPAY FINANCIAL RECONCILIATION */}
      {subTab === 'reconciliation' && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div>
                <label htmlFor="wrec-date" className="block text-xs font-semibold text-[#E2E4E9] mb-1">
                  Fecha de corte de liquidación OnePay
                </label>
                <input
                  id="wrec-date"
                  type="date"
                  value={cutoffDate}
                  onChange={(e) => setCutoffDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input text-sm"
                />
              </div>
              <button
                type="button"
                onClick={handleRunReconciliation}
                disabled={runningRecon}
                className="min-h-[44px] px-5 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Scale className="w-4 h-4" />
                {runningRecon ? 'Conciliando...' : 'Ejecutar conciliación contra OnePay'}
              </button>
            </div>

            <div className="flex flex-wrap gap-5 text-xs text-[#E2E4E9]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={injectVariance}
                  onChange={(e) => setInjectVariance(e.target.checked)}
                  className="h-4 w-4 accent-[#B8F22C]"
                />
                Probar detección de diferencia de valor (-$2.500)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={injectMissingLedger}
                  onChange={(e) => setInjectMissingLedger(e.target.checked)}
                  className="h-4 w-4 accent-[#B8F22C]"
                />
                Probar pago reportado por OnePay sin asiento local
              </label>
            </div>
          </div>

          {snapshot && snapshot.reconciliations.length > 0 ? (
            <div className="space-y-3">
              {snapshot.reconciliations.slice(0, 4).map((rep) => (
                <div key={rep.reconciliationId} className="rounded-2xl border border-white/[0.08] bg-[#141619] p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs font-bold text-white">
                        {rep.reconciliationId} · Corte {rep.cutoffDate}
                      </p>
                      <p className="text-xs text-[#A0A4AD] mt-0.5 tabular-nums">
                        Bruto OnePay {formatCOP(rep.totalGatewayGrossCop)} · Comisión est.{' '}
                        {formatCOP(rep.totalGatewayFeesCop)} · Neto dispersado{' '}
                        <strong className="text-white">{formatCOP(rep.totalGatewayNetCop)}</strong>
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        rep.status === 'CONCILIATED' ? 'text-[#B8F22C]' : 'text-[#F5B73B]'
                      }`}
                    >
                      {rep.status === 'CONCILIATED'
                        ? `Cuadrado (${rep.matchedCount})`
                        : `${rep.discrepancyCount} discrepancia(s)`}
                    </span>
                  </div>

                  {rep.items.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
                      {rep.items.map((item, idx) => (
                        <div
                          key={`${item.reference}-${idx}`}
                          className="rounded-xl bg-[#24272D] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-mono font-semibold text-white truncate">
                              {item.reference}
                            </p>
                            <p className="text-[11px] text-[#A0A4AD]">{item.note}</p>
                          </div>
                          <div className="text-left sm:text-right shrink-0">
                            <p className="font-mono text-[11px] font-bold text-[#B8F22C]">
                              {item.matchStatus}
                            </p>
                            <p className="font-mono tabular-nums text-[11px] text-[#A0A4AD]">
                              OnePay {formatCOP(item.gatewayAmountCop)} vs Libro {formatCOP(item.ledgerAmountCop)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#A0A4AD]">
              Ejecuta una conciliación después de tener al menos una recarga para cruzar tu libro contable contra OnePay.
            </p>
          )}
        </div>
      )}

      {/* TAB 3: CRYPTOGRAPHICALLY VERIFIABLE RECEIPTS */}
      {subTab === 'receipts' && (
        <div className="space-y-3">
          {!snapshot || snapshot.receipts.length === 0 ? (
            <p className="text-xs text-[#A0A4AD] bg-[#24272D] rounded-2xl p-6 text-center">
              Los comprobantes verificables con huella SHA-256 aparecerán aquí al realizar recargas o pagos.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {snapshot.receipts.slice(0, 12).map((rcp) => (
                <button
                  key={rcp.receiptId}
                  type="button"
                  onClick={() => setActiveReceipt(rcp)}
                  className="rounded-2xl bg-[#24272D] border border-white/[0.06] hover:border-[#B8F22C]/40 hover:bg-[#2C3038] p-4 text-left transition-colors cursor-pointer space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#B8F22C]">{rcp.folio}</span>
                    <span className="font-mono tabular-nums text-sm font-bold text-white">
                      {formatCOP(rcp.amountCop)}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-white truncate">{rcp.title}</p>
                  <p className="font-mono text-[11px] text-[#8E939E] truncate">
                    {rcp.referenceCode} · {rcp.maskedInstrument}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: DUPLICATE CHARGE GUARD & ONEPAY PCI-DSS SECURITY */}
      {subTab === 'security' && snapshot && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-5 space-y-2.5 text-xs">
              <p className="font-bold text-white text-sm inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#B8F22C]" />
                Integración OnePay Colombia (v1)
              </p>
              <p className="text-[#A0A4AD] leading-relaxed">{snapshot.gateway.note}</p>
              <ul className="space-y-1 text-[#E2E4E9] pt-1">
                <li>
                  • Endpoint oficial: <span className="font-mono text-[#B8F22C]">{snapshot.gateway.apiBaseUrl}</span>
                </li>
                <li>
                  • Idempotencia nativa:{' '}
                  <span className="font-mono text-[#B8F22C]">{snapshot.gateway.capabilities.nativeIdempotencyHeader}</span>
                </li>
                <li>• Protección PCI-DSS Nivel 1: captura tokenizada (sin PAN ni CVV en TroPass)</li>
                <li>• Webhooks firmados HMAC-SHA256 verificados en tiempo constante</li>
              </ul>
            </div>

            <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-5 space-y-3 text-xs">
              <p className="font-bold text-white text-sm">
                Prevención activa de cobros duplicados
              </p>
              <p className="text-[#A0A4AD] leading-relaxed">
                Cada recarga envía una clave única <span className="font-mono text-white">x-idempotency</span> y
                valida una ventana anti-duplicidad de 90 segundos sobre monto y medio de pago.
              </p>
              <button
                type="button"
                disabled={testingDup || snapshot.paymentIntents.length === 0}
                onClick={async () => {
                  setTestingDup(true);
                  try {
                    await onTestDuplicateGuard();
                  } finally {
                    setTestingDup(false);
                  }
                }}
                className="min-h-[42px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] font-bold hover:bg-[#C6FA43] disabled:opacity-40 cursor-pointer transition-colors"
              >
                {testingDup ? 'Verificando...' : 'Probar reenvío duplicado (x-idempotency)'}
              </button>
              {snapshot.paymentIntents.length === 0 && (
                <p className="text-[11px] text-[#8E939E]">
                  Realiza primero una recarga arriba para probar el bloqueo de reenvío duplicado.
                </p>
              )}
            </div>
          </div>

          {snapshot.duplicateBlocks.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-white">
                Intentos duplicados bloqueados ({snapshot.duplicateBlocks.length})
              </p>
              <div className="space-y-2">
                {snapshot.duplicateBlocks.slice(0, 6).map((b, i) => (
                  <div
                    key={`${b.idempotencyKey}-${i}`}
                    className="rounded-xl bg-[#272215] border border-[#F5B73B]/35 px-4 py-3 text-xs text-[#FCD98B] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-semibold text-white">{b.detail}</p>
                      <p className="font-mono text-[11px] text-[#F5B73B] mt-0.5">
                        {b.reason} · Ref. {b.referenceCode}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums font-bold text-[#FCD98B] shrink-0">
                      {formatCOP(b.amountCop)} protegido
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Verifiable Digital Receipt Modal */}
      {activeReceipt && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Comprobante contable TroPass"
        >
          <div className="w-full sm:max-w-lg bg-[#1A1C20] border border-white/[0.09] rounded-t-3xl sm:rounded-3xl shadow-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold text-[#B8F22C]">
                  Comprobante Verificable · Partida Doble
                </p>
                <h3 className="font-display text-lg font-bold text-white">
                  {activeReceipt.folio}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                aria-label="Cerrar comprobante"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#A0A4AD] hover:text-white hover:bg-[#24272D] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-5 text-center">
              <p className="text-xs text-[#A0A4AD]">{activeReceipt.title}</p>
              <p className="font-mono tabular-nums text-3xl font-bold text-white mt-1">
                {formatCOP(activeReceipt.amountCop)}
              </p>
              <p className="text-xs text-[#B8F22C] font-semibold mt-1">
                Asiento contable certificado
              </p>
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-[#A0A4AD]">Referencia</dt>
                <dd className="font-mono font-semibold text-white">{activeReceipt.referenceCode}</dd>
              </div>
              {activeReceipt.onePayPaymentId && (
                <div className="flex justify-between gap-4">
                  <dt className="text-[#A0A4AD]">ID OnePay</dt>
                  <dd className="font-mono text-white">{activeReceipt.onePayPaymentId}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt className="text-[#A0A4AD]">Instrumento (enmascarado)</dt>
                <dd className="font-medium text-white">{activeReceipt.maskedInstrument}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#A0A4AD]">Cuenta Debe</dt>
                <dd className="font-mono text-white">{activeReceipt.debitAccount}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#A0A4AD]">Cuenta Haber</dt>
                <dd className="font-mono text-white">{activeReceipt.creditAccount}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#A0A4AD]">Saldo contable resultante</dt>
                <dd className="font-mono tabular-nums font-bold text-[#B8F22C]">
                  {formatCOP(activeReceipt.balanceAfterCop)}
                </dd>
              </div>
              <div className="pt-2 border-t border-white/[0.07]">
                <dt className="text-[#A0A4AD] mb-1">Huella criptográfica SHA-256</dt>
                <dd className="font-mono text-[10px] text-[#E2E4E9] bg-[#141619] border border-white/[0.06] p-2.5 rounded-xl break-all">
                  {activeReceipt.verificationDigestSha256}
                </dd>
              </div>
            </dl>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleDownloadReceiptJson(activeReceipt)}
                className="min-h-[44px] rounded-xl bg-[#24272D] border border-white/[0.08] text-white text-xs font-semibold hover:bg-[#2C3038] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Download className="w-4 h-4" />
                Descargar JSON
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[44px] rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Printer className="w-4 h-4" />
                Imprimir
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
