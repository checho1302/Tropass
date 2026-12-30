import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Download,
  ExternalLink,
  Plus,
  Printer,
  Receipt,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { OnePayChannel, WalletBackendSnapshot } from '../../shared/walletTypes';
import { useTroPass } from '../context/TroPassContext';
import { troPassApi } from '../services/api/tropassClient';
import { walletBackendClient } from '../services/api/walletBackendClient';
import {
  formatCOP,
  formatDateCO,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
  type Transaction,
} from '../types/tropass';
import { VehicleSpendingLimitsCard } from './VehicleSpendingLimitsCard';
import { WalletLedgerSection } from './WalletLedgerSection';

const QUICK_AMOUNTS = [20000, 50000, 100000, 200000];
const PAYMENT_METHODS: { id: PaymentMethod; label: string; detail: string }[] = [
  { id: 'PSE', label: 'PSE', detail: 'Débito bancario · OnePay' },
  { id: 'NEQUI', label: 'Nequi', detail: 'Pago móvil instantáneo' },
  { id: 'DAVIPLATA', label: 'Daviplata', detail: 'Billetera móvil Colombia' },
  { id: 'CARD', label: 'Tarjeta', detail: 'OnePay Elements PCI-DSS' },
  { id: 'BREB', label: 'Bre-B', detail: 'Pago inmediato Colombia' },
];

type TxFilter = 'ALL' | 'TOLL' | 'RECHARGE' | 'AUTO_RECHARGE';

function createClientIdempotencyKey(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `TP-OP-${Date.now().toString(36).toUpperCase()}-${hex}`;
}

interface WalletViewProps {
  focusRechargeInitially?: boolean;
  onFocusHandled?: () => void;
  selectedTransaction: Transaction | null;
  onSelectTransaction: (tx: Transaction | null) => void;
  onShowToast: (msg: string) => void;
}

export function WalletView({
  focusRechargeInitially,
  onFocusHandled,
  selectedTransaction,
  onSelectTransaction,
  onShowToast,
}: WalletViewProps) {
  const { profile, credentials, transactions } = useTroPass();
  const [rechargeAmount, setRechargeAmount] = useState<number>(50000);
  const [customAmount, setCustomAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    profile?.preferredPaymentMethod || 'PSE'
  );
  const [recharging, setRecharging] = useState(false);
  const [rechargeError, setRechargeError] = useState<string | null>(null);
  const [pendingCheckoutUrl, setPendingCheckoutUrl] = useState<string | null>(null);

  // Auto-pay, auto-recharge & low-balance alerts form
  const [autoPayEnabled, setAutoPayEnabled] = useState(profile?.autoPayEnabled ?? true);
  const [autoRechargeEnabled, setAutoRechargeEnabled] = useState(
    profile?.autoRechargeEnabled ?? false
  );
  const [notifyLowBalance, setNotifyLowBalance] = useState(profile?.notifyLowBalance ?? true);
  const [autoThreshold, setAutoThreshold] = useState(
    String(profile?.autoRechargeThreshold ?? 30000)
  );
  const [autoAmount, setAutoAmount] = useState(String(profile?.autoRechargeAmount ?? 50000));
  const [autoMethod, setAutoMethod] = useState<PaymentMethod>(
    profile?.preferredPaymentMethod || 'PSE'
  );
  const [savingAuto, setSavingAuto] = useState(false);

  // Backend ledger & OnePay state
  const [walletSnapshot, setWalletSnapshot] = useState<WalletBackendSnapshot | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const syncedOnceRef = useRef(false);

  // History filters
  const [filter, setFilter] = useState<TxFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const loadWalletBackend = useCallback(async () => {
    try {
      const state = await walletBackendClient.getState();
      setWalletSnapshot(state);
    } catch {
      // Backend snapshot loads cleanly once user session is active
    } finally {
      setLedgerLoading(false);
    }
  }, []);

  useEffect(() => {
    if (profile) {
      setAutoPayEnabled(profile.autoPayEnabled);
      setAutoRechargeEnabled(profile.autoRechargeEnabled);
      setNotifyLowBalance(profile.notifyLowBalance);
      setAutoThreshold(String(profile.autoRechargeThreshold));
      setAutoAmount(String(profile.autoRechargeAmount));
      setAutoMethod(profile.preferredPaymentMethod);
    }
  }, [profile]);

  // Sync existing Firestore movements into the backend double-entry accounting ledger once per session
  useEffect(() => {
    if (!profile) return;
    const syncAndLoad = async () => {
      if (!syncedOnceRef.current && transactions.length > 0) {
        syncedOnceRef.current = true;
        await walletBackendClient
          .syncHistory(
            transactions.map((t) => ({
              referenceCode: t.referenceCode,
              type: t.type,
              direction: t.direction,
              amount: t.amount,
              balanceAfter: t.balanceAfter,
              title: t.title,
              paymentMethod: t.paymentMethod,
              vehiclePlate: t.vehiclePlate,
              createdAtIso: t.createdAt?.toDate?.()?.toISOString(),
            }))
          )
          .catch(() => undefined);
      }
      await loadWalletBackend();
    };
    void syncAndLoad();
  }, [profile, transactions, loadWalletBackend]);

  useEffect(() => {
    if (focusRechargeInitially) {
      const el = document.getElementById('tropass-recharge-section');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onFocusHandled?.();
    }
  }, [focusRechargeInitially, onFocusHandled]);

  const effectiveAmount = customAmount ? Number(customAmount.replace(/\D/g, '')) : rechargeAmount;
  const walletBalance = profile?.walletBalance ?? 0;
  const lowBalanceThreshold = profile?.autoRechargeThreshold ?? 30000;
  const isBalanceZero = walletBalance <= 0;
  const isBalanceLow = walletBalance > 0 && walletBalance < lowBalanceThreshold;

  const handleRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setRechargeError(null);
    setPendingCheckoutUrl(null);

    if (!effectiveAmount || effectiveAmount < 10000) {
      setRechargeError('El monto mínimo de recarga es $10.000 COP.');
      return;
    }

    setRecharging(true);
    try {
      const idempotencyKey = createClientIdempotencyKey();
      const opRes = await walletBackendClient.createOnePayPayment({
        amountCop: effectiveAmount,
        method: paymentMethod as OnePayChannel,
        title: `Recarga TroPass (${paymentMethod})`,
        idempotencyKey,
        phone: profile.phone || undefined,
        autoConfirmInSandbox: true,
      });

      if (opRes.idempotentReplay) {
        await loadWalletBackend();
        onShowToast('Prevención de duplicados: la recarga ya había sido procesada sin doble cobro.');
        return;
      }

      if (opRes.intent.status === 'PENDING' && opRes.intent.checkoutUrl) {
        setPendingCheckoutUrl(opRes.intent.checkoutUrl);
        await loadWalletBackend();
        onShowToast(
          `Orden OnePay creada (${opRes.intent.reference}). Completa el pago para acreditar tu saldo.`
        );
        return;
      }

      const res = await troPassApi.rechargeWallet(
        profile,
        effectiveAmount,
        paymentMethod,
        credentials,
        {
          referenceCode: opRes.intent.reference,
          subtitle: `OnePay ${opRes.intent.onePayPaymentId} · ${opRes.intent.maskedInstrument}`,
        }
      );

      setCustomAmount('');
      await loadWalletBackend();
      onShowToast(
        `Recarga de ${formatCOP(effectiveAmount)} acreditada vía OnePay (${res.referenceCode}).`
      );
    } catch (err) {
      setRechargeError(err instanceof Error ? err.message : 'No se pudo procesar la recarga.');
    } finally {
      setRecharging(false);
    }
  };

  const handleTestDuplicateGuard = async () => {
    const lastIntent = walletSnapshot?.paymentIntents[0];
    if (!lastIntent) return;
    try {
      const replay = await walletBackendClient.createOnePayPayment({
        amountCop: lastIntent.amountCop,
        method: lastIntent.method,
        title: lastIntent.title,
        idempotencyKey: lastIntent.idempotencyKey,
      });
      await loadWalletBackend();
      if (replay.idempotentReplay) {
        onShowToast(
          `Cobro duplicado prevenido: OnePay devolvió la orden original ${replay.intent.reference} sin doble cargo.`
        );
      }
    } catch (err) {
      await loadWalletBackend();
      onShowToast(err instanceof Error ? err.message : 'Cobro duplicado bloqueado por seguridad.');
    }
  };

  const handleSaveAutoConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingAuto(true);
    try {
      await Promise.all([
        troPassApi.updateAutoSettings(profile.uid, {
          autoPayEnabled,
          autoRechargeEnabled,
          autoRechargeThreshold: Number(autoThreshold) || 30000,
          autoRechargeAmount: Math.max(10000, Number(autoAmount) || 50000),
          preferredPaymentMethod: autoMethod,
        }),
        troPassApi.updateNotificationPreferences(profile.uid, {
          notifyTollPayments: profile.notifyTollPayments,
          notifyLowBalance,
          notifyPromotions: profile.notifyPromotions,
        }),
      ]);
      onShowToast('Configuración de pagos automáticos, recargas y alertas guardada.');
    } finally {
      setSavingAuto(false);
    }
  };

  const filteredTx = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (filter !== 'ALL' && tx.type !== filter) return false;
      if (!q) return true;
      return (
        tx.title.toLowerCase().includes(q) ||
        tx.vehiclePlate.toLowerCase().includes(q) ||
        tx.referenceCode.toLowerCase().includes(q) ||
        tx.tollName.toLowerCase().includes(q)
      );
    });
  }, [transactions, filter, searchQuery]);

  const handleDownloadCsv = () => {
    if (filteredTx.length === 0) return;
    const headers = [
      'Fecha',
      'Referencia',
      'Tipo',
      'Descripción',
      'Placa',
      'Método',
      'Dirección',
      'Monto COP',
      'Saldo Posterior COP',
    ];
    const rows = filteredTx.map((t) => [
      formatDateCO(t.createdAt),
      t.referenceCode,
      t.type,
      `"${t.title.replace(/"/g, '""')}"`,
      t.vehiclePlate || '-',
      PAYMENT_METHOD_LABELS[t.paymentMethod],
      t.direction,
      t.amount,
      t.balanceAfter,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tropass-historial-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    onShowToast('Historial exportado en formato CSV.');
  };

  return (
    <div className="space-y-9 animate-tropass-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[13px] text-[#8E939E]">
            Saldo COP · Procesamiento OnePay · Libro contable y límites por vehículo
          </p>
          <h1 className="font-display text-3xl sm:text-[34px] font-bold text-white leading-tight mt-1">
            Billetera Digital
          </h1>
        </div>
        {walletSnapshot && (
          <p className="text-xs text-[#8E939E] inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#B8F22C] shrink-0" />
            <span>
              OnePay Colombia:{' '}
              <strong className="font-mono text-white">{walletSnapshot.gateway.mode}</strong>
            </span>
          </p>
        )}
      </div>

      {/* Contextual Insufficient / Low-Balance Alert */}
      {(isBalanceZero || isBalanceLow) && (
        <div
          role="status"
          className={`rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border ${
            isBalanceZero
              ? 'bg-[#2A181A] border-[#F05252]/35 text-[#FCA5A5]'
              : 'bg-[#272215] border-[#F5B73B]/35 text-[#FCD98B]'
          }`}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className={`w-5 h-5 mt-0.5 shrink-0 ${
                isBalanceZero ? 'text-[#F05252]' : 'text-[#F5B73B]'
              }`}
            />
            <div>
              <p className="text-sm font-bold text-white">
                {isBalanceZero
                  ? 'Saldo insuficiente para pasos automáticos en peajes'
                  : `Saldo por debajo del umbral configurado (${formatCOP(lowBalanceThreshold)})`}
              </p>
              <p className="text-xs opacity-90 mt-0.5">
                {profile?.autoRechargeEnabled
                  ? `Tienes recarga automática activa de ${formatCOP(profile.autoRechargeAmount)} vía ${profile.preferredPaymentMethod}. También puedes recargar ahora mismo.`
                  : 'Recarga tu billetera vía OnePay o activa la recarga automática para evitar detenciones en el carril electrónico.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setRechargeAmount(Math.max(50000, profile?.autoRechargeAmount || 50000));
              setCustomAmount('');
              document.getElementById('tropass-recharge-section')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="self-start sm:self-auto min-h-[42px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Recargar ahora
          </button>
        </div>
      )}

      {/* Top Grid: OnePay Manual Recharge + Auto-Pay & Auto-Recharge Config */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Manual Recharge Panel (OnePay Colombia) */}
        <section
          id="tropass-recharge-section"
          className="lg:col-span-7 rounded-[28px] surface-card p-6 sm:p-8 space-y-6"
        >
          <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-white/[0.07]">
            <div>
              <p className="text-xs text-[#8E939E]">Saldo disponible</p>
              <p className="font-display tabular-nums text-3xl sm:text-4xl font-extrabold text-white mt-1">
                {formatCOP(walletBalance)}
              </p>
            </div>
            <p className="text-xs text-[#B8F22C] font-semibold">
              Pasarela OnePay · Idempotencia activa
            </p>
          </div>

          <form onSubmit={handleRecharge} className="space-y-5">
            <div>
              <p className="text-xs font-semibold text-[#D1D5DB] mb-2.5">
                Selecciona un monto rápido
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {QUICK_AMOUNTS.map((amt) => {
                  const active = !customAmount && rechargeAmount === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setRechargeAmount(amt);
                        setCustomAmount('');
                      }}
                      className={`min-h-[48px] px-3 py-2 rounded-xl font-mono tabular-nums text-sm font-bold border transition-all cursor-pointer ${
                        active
                          ? 'bg-[#B8F22C] text-[#111214] border-[#B8F22C]'
                          : 'bg-[#24272D] text-white border-white/[0.07] hover:bg-[#2C3038]'
                      }`}
                    >
                      {formatCOP(amt)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="custom-amount" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                O ingresa otro valor en COP (mín. $10.000)
              </label>
              <input
                id="custom-amount"
                type="text"
                inputMode="numeric"
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value.replace(/\D/g, ''))}
                placeholder="Ej. 75000"
                className="w-full min-h-[46px] px-4 rounded-xl tropass-input font-mono tabular-nums text-sm"
              />
            </div>

            <div>
              <p className="text-xs font-semibold text-[#D1D5DB] mb-2.5">
                Medio de pago OnePay Colombia
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {PAYMENT_METHODS.map((m) => {
                  const selected = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod(m.id)}
                      className={`min-h-[56px] p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#B8F22C] bg-[#B8F22C]/[0.1]'
                          : 'border-white/[0.08] bg-[#24272D] hover:bg-[#2C3038]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-sm font-semibold text-white">{m.label}</span>
                        {selected && <Check className="w-4 h-4 text-[#B8F22C] shrink-0" />}
                      </div>
                      <p className="text-[11px] text-[#8E939E] mt-0.5 truncate">{m.detail}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {pendingCheckoutUrl && (
              <div className="p-4 rounded-2xl bg-[#24272D] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <p className="text-white">
                  Tu orden OnePay está lista. Finaliza el pago en la pasarela segura y el webhook acreditará el saldo automáticamente.
                </p>
                <a
                  href={pendingCheckoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  Ir a OnePay <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            {rechargeError && (
              <div role="alert" className="p-3.5 rounded-xl bg-[#2A181A] border border-[#F05252]/35 text-xs text-[#FCA5A5]">
                {rechargeError}
              </div>
            )}

            <button
              type="submit"
              disabled={recharging}
              className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {recharging
                ? 'Procesando vía OnePay...'
                : `Recargar ${formatCOP(effectiveAmount || 0)} vía ${paymentMethod}`}
            </button>
          </form>
        </section>

        {/* Auto-Pay, Auto-Recharge & Insufficient Balance Alert Configuration */}
        <section className="lg:col-span-5 rounded-[28px] surface-card p-6 sm:p-7">
          <div className="flex items-center gap-2.5 mb-5">
            <SlidersHorizontal className="w-5 h-5 text-[#B8F22C]" />
            <h2 className="font-display text-lg font-bold text-white">
              Pagos, recargas y alertas
            </h2>
          </div>

          <form onSubmit={handleSaveAutoConfig} className="space-y-4">
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-white">Débito automático en peajes</p>
                <p className="text-xs text-[#8E939E] mt-0.5">
                  Autoriza el descuento inmediato al leer tu TAG RFID o credencial QR.
                </p>
              </div>
              <input
                type="checkbox"
                checked={autoPayEnabled}
                onChange={(e) => setAutoPayEnabled(e.target.checked)}
                className="mt-1 h-5 w-5 accent-[#B8F22C] rounded cursor-pointer shrink-0"
              />
            </label>

            <div className="border-t border-white/[0.07] pt-4">
              <label className="flex items-start justify-between gap-4 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-white">Recarga automática OnePay</p>
                  <p className="text-xs text-[#8E939E] mt-0.5">
                    Recarga automáticamente cuando tu saldo baje del umbral mínimo configurado.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={autoRechargeEnabled}
                  onChange={(e) => setAutoRechargeEnabled(e.target.checked)}
                  className="mt-1 h-5 w-5 accent-[#B8F22C] rounded cursor-pointer shrink-0"
                />
              </label>
            </div>

            <div className="border-t border-white/[0.07] pt-4">
              <label className="flex items-start justify-between gap-4 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-white">Alertas de saldo insuficiente</p>
                  <p className="text-xs text-[#8E939E] mt-0.5">
                    Notifica inmediatamente si tu saldo baja del umbral o resulta insuficiente en un peaje.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={notifyLowBalance}
                  onChange={(e) => setNotifyLowBalance(e.target.checked)}
                  className="mt-1 h-5 w-5 accent-[#B8F22C] rounded cursor-pointer shrink-0"
                />
              </label>
            </div>

            <div className="space-y-3 pt-1">
              <div>
                <label htmlFor="auto-threshold" className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                  Umbral de alerta y recarga automática (COP)
                </label>
                <input
                  id="auto-threshold"
                  type="number"
                  min={0}
                  step={5000}
                  value={autoThreshold}
                  onChange={(e) => setAutoThreshold(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono tabular-nums text-sm"
                />
              </div>

              <div>
                <label htmlFor="auto-amount" className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                  Monto de cada recarga automática (COP)
                </label>
                <input
                  id="auto-amount"
                  type="number"
                  min={10000}
                  step={10000}
                  value={autoAmount}
                  onChange={(e) => setAutoAmount(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono tabular-nums text-sm"
                />
              </div>

              <div>
                <label htmlFor="auto-method" className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                  Medio preferido OnePay
                </label>
                <select
                  id="auto-method"
                  value={autoMethod}
                  onChange={(e) => setAutoMethod(e.target.value as PaymentMethod)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input text-sm"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} — {m.detail}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingAuto}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#24272D] hover:bg-[#2C3038] border border-white/[0.08] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              {savingAuto ? 'Guardando...' : 'Guardar configuración'}
            </button>
          </form>
        </section>
      </div>

      {/* Per-Vehicle Spending Limits */}
      <VehicleSpendingLimitsCard onShowToast={onShowToast} />

      {/* Double-Entry Accounting Ledger, OnePay Reconciliation, Verifiable Receipts & Duplicate Guard */}
      <WalletLedgerSection
        snapshot={walletSnapshot}
        loading={ledgerLoading}
        onRefresh={loadWalletBackend}
        onTestDuplicateGuard={handleTestDuplicateGuard}
        onShowToast={onShowToast}
      />

      {/* Transaction History */}
      <section aria-label="Historial de movimientos" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold text-white">Historial de movimientos</h2>
          <button
            type="button"
            disabled={filteredTx.length === 0}
            onClick={handleDownloadCsv}
            className="self-start sm:self-auto min-h-[44px] px-4 py-2 rounded-xl bg-[#1A1C20] border border-white/[0.08] text-xs font-semibold text-white hover:bg-[#24272D] disabled:opacity-40 inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#B8F22C]" />
            Descargar CSV
          </button>
        </div>

        {/* Filter Bar & Search */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#1A1C20] border border-white/[0.07] rounded-xl overflow-x-auto">
            {(
              [
                { id: 'ALL', label: 'Todos' },
                { id: 'TOLL', label: 'Peajes' },
                { id: 'RECHARGE', label: 'Recargas' },
                { id: 'AUTO_RECHARGE', label: 'Automáticas' },
              ] as { id: TxFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === tab.id
                    ? 'bg-[#B8F22C] text-[#111214]'
                    : 'text-[#A0A4AD] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 md:max-w-xs">
            <Search className="w-4 h-4 text-[#8E939E] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar peaje, placa o referencia..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl tropass-input text-sm"
            />
          </div>
        </div>

        <div className="rounded-[24px] surface-card divide-y divide-white/[0.06] overflow-hidden">
          {filteredTx.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-white">No hay movimientos que coincidan</p>
              <p className="text-xs text-[#8E939E] mt-1">
                Prueba cambiando los filtros o realiza una recarga vía OnePay para comenzar.
              </p>
            </div>
          ) : (
            filteredTx.map((tx) => {
              const isCredit = tx.direction === 'CREDIT';
              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onSelectTransaction(tx)}
                  className="w-full min-h-[68px] px-5 py-4 flex items-center justify-between gap-4 hover:bg-[#22252A] transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                        isCredit
                          ? 'bg-[#B8F22C]/15 text-[#B8F22C]'
                          : 'bg-[#24272D] text-white'
                      }`}
                    >
                      {isCredit ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{tx.title}</p>
                      <p className="text-xs text-[#8E939E] truncate mt-0.5">
                        {tx.vehiclePlate ? `${tx.vehiclePlate} · ` : ''}
                        {PAYMENT_METHOD_LABELS[tx.paymentMethod]} · {formatDateCO(tx.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono tabular-nums text-sm font-bold ${
                        isCredit ? 'text-[#B8F22C]' : 'text-white'
                      }`}
                    >
                      {isCredit ? '+' : '-'}
                      {formatCOP(tx.amount)}
                    </p>
                    <p className="font-mono tabular-nums text-[11px] text-[#707580] mt-0.5">
                      Saldo {formatCOP(tx.balanceAfter)}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Receipt Modal */}
      {selectedTransaction && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Comprobante de transacción"
        >
          <div className="w-full sm:max-w-md bg-[#1A1C20] border border-white/[0.08] text-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-6 space-y-5">
            <div className="w-10 h-1.5 bg-white/20 rounded-full mx-auto -mt-2 sm:hidden" />
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#B8F22C]/15 text-[#B8F22C] flex items-center justify-center">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    Comprobante TroPass
                  </h3>
                  <p className="font-mono text-xs text-[#8E939E]">
                    {selectedTransaction.referenceCode}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelectTransaction(null)}
                aria-label="Cerrar comprobante"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#A0A4AD] hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#24272D] p-5 text-center">
              <p className="text-xs text-[#A0A4AD]">{selectedTransaction.title}</p>
              <p
                className={`font-mono tabular-nums text-3xl font-bold mt-1 ${
                  selectedTransaction.direction === 'CREDIT' ? 'text-[#B8F22C]' : 'text-white'
                }`}
              >
                {selectedTransaction.direction === 'CREDIT' ? '+' : '-'}
                {formatCOP(selectedTransaction.amount)}
              </p>
              <p className="text-xs text-[#B8F22C] font-semibold mt-1">Transacción completada</p>
            </div>

            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-[#8E939E]">Fecha y hora</dt>
                <dd className="font-medium text-white text-right">
                  {formatDateCO(selectedTransaction.createdAt)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#8E939E]">Canal / Medio</dt>
                <dd className="font-medium text-white text-right">
                  {PAYMENT_METHOD_LABELS[selectedTransaction.paymentMethod]}
                </dd>
              </div>
              {selectedTransaction.vehiclePlate && (
                <div className="flex justify-between gap-4">
                  <dt className="text-[#8E939E]">Vehículo</dt>
                  <dd className="font-mono font-semibold text-white">
                    {selectedTransaction.vehiclePlate}
                    {selectedTransaction.tollCategory
                      ? ` · Cat. ${selectedTransaction.tollCategory}`
                      : ''}
                  </dd>
                </div>
              )}
              {selectedTransaction.subtitle && (
                <div className="flex justify-between gap-4">
                  <dt className="text-[#8E939E]">Detalle</dt>
                  <dd className="text-white text-right max-w-[230px]">
                    {selectedTransaction.subtitle}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-4 pt-2 border-t border-white/[0.08]">
                <dt className="text-[#8E939E]">Saldo resultante</dt>
                <dd className="font-mono tabular-nums font-bold text-white">
                  {formatCOP(selectedTransaction.balanceAfter)}
                </dd>
              </div>
            </dl>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[46px] rounded-xl bg-[#24272D] text-white text-sm font-semibold hover:bg-[#2C3038] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Imprimir
              </button>
              <button
                type="button"
                onClick={() => onSelectTransaction(null)}
                className="min-h-[46px] rounded-xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] transition-colors cursor-pointer"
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
