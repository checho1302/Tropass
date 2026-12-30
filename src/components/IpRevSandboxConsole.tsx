import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  FileCheck2,
  Layers,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Scale,
  Server,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import type {
  IpRevAccountModality,
  IpRevBalanceQueryResponse,
  IpRevChargeValidationResult,
  IpRevControlListSnapshot,
  IpRevControlListState,
  IpRevDiscrepancyType,
  IpRevIdentificationChannel,
  IpRevOperatorSettlementRow,
  IpRevSandboxStateSnapshot,
  IpRevValidationCode,
  IpRevVehicleCategory,
} from '../../shared/iprevTypes';
import { useTroPass } from '../context/TroPassContext';
import { ipRevBackendClient } from '../services/api/iprevBackendClient';

function formatCOP(amount: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(amount);
}

type SandboxTab = 'vehicles_tags' | 'passages' | 'reconciliation' | 'discrepancies';

const CATEGORIES: IpRevVehicleCategory[] = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

const VALIDATION_CODE_LABELS: Record<IpRevValidationCode, string> = {
  OK: 'Validación aprobada',
  OVERCHARGE_ART27: 'Sobrecobro bloqueado (Art. 27 Res. 20213040035125)',
  CATEGORY_MISMATCH: 'Categoría detectada distinta a la vinculada',
  DUPLICATE_PASSAGE: 'Paso duplicado detectado (ventana anti-passback)',
  TAG_NOT_IN_POSITIVE_LIST: 'TAG fuera de Lista Positiva',
  INVALID_ISO18000_63_FORMAT: 'Formato TID/EPC no cumple ISO/IEC 18000-63',
  VEHICLE_NOT_BOUND: 'Vehículo sin vinculación IP/REV activa',
  SERVICE_SUSPENDED: 'Servicio vehicular suspendido',
  INSUFFICIENT_BALANCE: 'Saldo insuficiente para la tarifa oficial',
};

const LIST_STATE_LABELS: Record<IpRevControlListState, string> = {
  PENDING_AUTHORIZATION: 'Pendiente autorización',
  POSITIVE_LIST: 'Lista Positiva',
  NEGATIVE_LIST: 'Lista Negativa',
  SUSPENDED: 'Suspendido',
};

const DISCREPANCY_LABELS: Record<IpRevDiscrepancyType, string> = {
  DUPLICATE_CHARGE: 'Cobro duplicado',
  OVERCHARGE_ART27: 'Sobrecobro Art. 27',
  CATEGORY_MISMATCH: 'Categoría incorrecta',
  ANTENNA_MISREAD: 'Lectura errónea de antena',
  UNRECOGNIZED_PASSAGE: 'Paso no reconocido',
};

const ENDPOINT_CATALOG = [
  { method: 'POST', path: '/api/iprev/vehicles/bind', domain: 'Registro y vinculación vehicular' },
  { method: 'POST', path: '/api/iprev/tags/register', domain: 'TAG ISO/IEC 18000-63 (TID/EPC/CRC-16)' },
  { method: 'GET', path: '/api/iprev/lists/control', domain: 'Listas de Control (Positiva / Negativa)' },
  { method: 'POST', path: '/api/iprev/balances/query', domain: 'Consulta de saldos y elegibilidad' },
  { method: 'POST', path: '/api/iprev/charges/validate', domain: 'Validación Art. 27 y anti-duplicidad' },
  { method: 'POST', path: '/api/iprev/transactions/ingest', domain: 'Recepción idempotente de pasos OP -> INT' },
  { method: 'POST', path: '/api/iprev/reconciliation/run', domain: 'Conciliación financiera Anexo 2' },
  { method: 'POST', path: '/api/iprev/discrepancies', domain: 'PQRS OBIP, discrepancias y devoluciones' },
];

function randomHex(length: number): string {
  const chars = '0123456789ABCDEF';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % 16];
  }
  return out;
}

interface IpRevSandboxConsoleProps {
  onShowToast: (msg: string) => void;
}

export function IpRevSandboxConsole({ onShowToast }: IpRevSandboxConsoleProps) {
  const { vehicles, getCredentialByVehicleId } = useTroPass();

  const [snapshot, setSnapshot] = useState<IpRevSandboxStateSnapshot | null>(null);
  const [controlList, setControlList] = useState<IpRevControlListSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<SandboxTab>('vehicles_tags');

  // Tab 1: Vehicle binding & TAG form
  const [bindPlate, setBindPlate] = useState('');
  const [bindCategory, setBindCategory] = useState<IpRevVehicleCategory>('I');
  const [bindModality, setBindModality] = useState<IpRevAccountModality>('PREPAGO');
  const [bindAlprReady, setBindAlprReady] = useState(true);

  const [tagPlate, setTagPlate] = useState('');
  const [tagTidHex, setTagTidHex] = useState(() => `E28011${randomHex(18)}`);
  const [tagEpcHex, setTagEpcHex] = useState(() => `3034${randomHex(20)}`);

  // Tab 2: Balance query, charge validation & passage ingestion
  const [passagePlate, setPassagePlate] = useState('');
  const [passageStationCode, setPassageStationCode] = useState('ST-SBX-ANDES');
  const [passageCategory, setPassageCategory] = useState<IpRevVehicleCategory>('I');
  const [passageChannel, setPassageChannel] = useState<IpRevIdentificationChannel>('RFID_ISO18000_63');
  const [passageAmount, setPassageAmount] = useState<number>(13400);
  const [passageOpId, setPassageOpId] = useState('');
  const [balanceResult, setBalanceResult] = useState<IpRevBalanceQueryResponse | null>(null);
  const [validationResult, setValidationResult] = useState<IpRevChargeValidationResult | null>(null);

  // Tab 3: Reconciliation
  const [reconOperatorCode, setReconOperatorCode] = useState('OP-SBX-NORTE');
  const [reconCutoffDate, setReconCutoffDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reconInjectVariance, setReconInjectVariance] = useState(false);
  const [reconInjectMissingOp, setReconInjectMissingOp] = useState(false);

  // Tab 4: Discrepancies & refunds
  const [discTxId, setDiscTxId] = useState('');
  const [discType, setDiscType] = useState<IpRevDiscrepancyType>('OVERCHARGE_ART27');
  const [discClaimAmount, setDiscClaimAmount] = useState('');
  const [discDescription, setDiscDescription] = useState('');

  const loadSandbox = useCallback(async () => {
    setErrorBanner(null);
    try {
      const [stateRes, listRes] = await Promise.all([
        ipRevBackendClient.getSandboxState(),
        ipRevBackendClient.getControlList(),
      ]);
      setSnapshot(stateRes);
      setControlList(listRes);

      if (stateRes.bindings.length > 0) {
        const firstPlate = stateRes.bindings[0].plate;
        setTagPlate((prev) => prev || firstPlate);
        setPassagePlate((prev) => prev || firstPlate);
      }
      if (stateRes.stations.length > 0) {
        setPassageStationCode((prev) => prev || stateRes.stations[0].stationCode);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'No se pudo consultar el motor backend IP/REV.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSandbox();
  }, [loadSandbox]);

  const selectedStation = useMemo(
    () => snapshot?.stations.find((s) => s.stationCode === passageStationCode) ?? snapshot?.stations[0],
    [snapshot, passageStationCode]
  );

  const selectedBinding = useMemo(
    () => snapshot?.bindings.find((b) => b.plate === passagePlate),
    [snapshot, passagePlate]
  );

  const selectedTag = useMemo(
    () => snapshot?.tags.find((t) => t.plate === passagePlate && t.listState === 'POSITIVE_LIST')
      ?? snapshot?.tags.find((t) => t.plate === passagePlate),
    [snapshot, passagePlate]
  );

  const refundableTransactions = useMemo(
    () =>
      (snapshot?.transactions ?? []).filter(
        (tx) => tx.debitedAmountCop > 0 && tx.status !== 'REFUNDED'
      ),
    [snapshot]
  );

  const uniqueOperators = useMemo(() => {
    if (!snapshot) return [];
    const seen = new Map<string, string>();
    for (const s of snapshot.stations) {
      seen.set(s.operatorCode, s.operatorName);
    }
    return Array.from(seen.entries()).map(([code, name]) => ({ code, name }));
  }, [snapshot]);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    setErrorBanner(null);
    try {
      await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error ejecutando operación IP/REV.';
      setErrorBanner(msg);
      onShowToast(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleTopUpSandbox = () =>
    runAction('topup', async () => {
      const res = await ipRevBackendClient.topUpSandbox(50000);
      await loadSandbox();
      onShowToast(`Saldo Sandbox actualizado: ${formatCOP(res.balanceCop)}.`);
    });

  const handleResetSandbox = () =>
    runAction('reset', async () => {
      const next = await ipRevBackendClient.resetSandbox();
      setSnapshot(next);
      setBalanceResult(null);
      setValidationResult(null);
      setTagPlate('');
      setPassagePlate('');
      setDiscTxId('');
      const listRes = await ipRevBackendClient.getControlList();
      setControlList(listRes);
      onShowToast('Entorno de pruebas IP/REV reiniciado.');
    });

  const handleBindVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    void runAction('bind', async () => {
      const { binding } = await ipRevBackendClient.bindVehicle({
        plate: bindPlate,
        category: bindCategory,
        modality: bindModality,
        alprReady: bindAlprReady,
      });
      setBindPlate('');
      setTagPlate(binding.plate);
      setPassagePlate(binding.plate);
      setPassageCategory(binding.category);
      if (selectedStation) {
        setPassageAmount(selectedStation.officialTariffsCop[binding.category]);
      }
      await loadSandbox();
      onShowToast(`Vehículo ${binding.plate} vinculado en el motor IP/REV (${binding.bindingId}).`);
    });
  };

  const handleSyncFromTroPass = (vehicleId: string) => {
    const v = vehicles.find((item) => item.id === vehicleId);
    if (!v) return;
    const cred = getCredentialByVehicleId(v.id);
    void runAction(`sync-${v.id}`, async () => {
      const { binding } = await ipRevBackendClient.bindVehicle({
        plate: v.plate,
        category: v.category,
        credentialCode: cred?.credentialCode,
        modality: 'PREPAGO',
        alprReady: true,
      });
      setTagPlate(binding.plate);
      setPassagePlate(binding.plate);
      setPassageCategory(binding.category);
      if (selectedStation) {
        setPassageAmount(selectedStation.officialTariffsCop[binding.category]);
      }
      await loadSandbox();
      onShowToast(`Placa ${binding.plate} sincronizada desde TroPass al Sandbox IP/REV.`);
    });
  };

  const handleToggleVehicleStatus = (plate: string, current: 'ACTIVE' | 'SUSPENDED') =>
    runAction(`veh-status-${plate}`, async () => {
      const next = current === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
      await ipRevBackendClient.updateVehicleStatus(plate, next);
      await loadSandbox();
      onShowToast(`Vehículo ${plate} actualizado a ${next === 'ACTIVE' ? 'ACTIVO' : 'SUSPENDIDO'}.`);
    });

  const handleRegisterTag = (e: React.FormEvent) => {
    e.preventDefault();
    void runAction('register-tag', async () => {
      const { tag } = await ipRevBackendClient.registerTag({
        plate: tagPlate,
        tidHex: tagTidHex,
        epcHex: tagEpcHex,
        providerLabel: 'Entorno Sandbox Independiente TroPass',
        initialListState: 'POSITIVE_LIST',
      });
      setTagTidHex(`E28011${randomHex(18)}`);
      setTagEpcHex(`3034${randomHex(20)}`);
      await loadSandbox();
      onShowToast(`TAG de prueba registrado (CRC-16: ${tag.crc16Hex}) en Lista Positiva Sandbox.`);
    });
  };

  const handleChangeTagState = (tagId: string, nextState: IpRevControlListState) =>
    runAction(`tag-state-${tagId}`, async () => {
      await ipRevBackendClient.updateTagStatus(tagId, nextState);
      await loadSandbox();
      onShowToast(`Estado de TAG actualizado a ${LIST_STATE_LABELS[nextState]}.`);
    });

  const handleQueryBalance = () =>
    runAction('query-balance', async () => {
      const res = await ipRevBackendClient.queryBalance({
        plate: passagePlate,
        tidHex: selectedTag?.tidHex,
        stationCode: passageStationCode,
      });
      setBalanceResult(res);
      onShowToast(
        res.eligibleForElectronicLane
          ? `Carril electrónico habilitado para ${res.plate}.`
          : `Elegibilidad restringida para ${res.plate}. Revisa los códigos.`
      );
    });

  const handleValidateOnly = () =>
    runAction('validate-charge', async () => {
      const res = await ipRevBackendClient.validateCharge({
        operatorCode: selectedStation?.operatorCode || 'OP-SBX-NORTE',
        stationCode: passageStationCode,
        operatorPassageId: passageOpId.trim() || `OP-CHK-${Date.now().toString(36).toUpperCase()}`,
        plate: passagePlate,
        tidHex: passageChannel === 'RFID_ISO18000_63' ? selectedTag?.tidHex : undefined,
        epcHex: passageChannel === 'RFID_ISO18000_63' ? selectedTag?.epcHex : undefined,
        detectedCategory: passageCategory,
        chargedAmountCop: Number(passageAmount),
        channel: passageChannel,
      });
      setValidationResult(res);
      onShowToast(
        res.valid
          ? 'Validación previa aprobada conforme al Art. 27.'
          : 'Cobro bloqueado por reglas de validación IP/REV.'
      );
    });

  const handleIngestPassage = () =>
    runAction('ingest-passage', async () => {
      const res = await ipRevBackendClient.ingestTransaction({
        operatorCode: selectedStation?.operatorCode || 'OP-SBX-NORTE',
        stationCode: passageStationCode,
        laneId: 'CARRIL-REV-02',
        operatorPassageId: passageOpId.trim() || undefined,
        plate: passagePlate,
        tidHex: passageChannel === 'RFID_ISO18000_63' ? selectedTag?.tidHex : undefined,
        epcHex: passageChannel === 'RFID_ISO18000_63' ? selectedTag?.epcHex : undefined,
        detectedCategory: passageCategory,
        chargedAmountCop: Number(passageAmount),
        channel: passageChannel,
      });
      setValidationResult(res.validation);
      setPassageOpId(res.transaction.operatorPassageId);
      await loadSandbox();
      if (res.idempotentReplay) {
        onShowToast(`Idempotencia verificada: ${res.transaction.operatorPassageId} ya había sido procesado sin doble débito.`);
      } else if (res.transaction.status === 'APPROVED') {
        onShowToast(`Paso aprobado y debitado: ${formatCOP(res.transaction.debitedAmountCop)}.`);
      } else {
        onShowToast('Paso recibido y rechazado automáticamente por protección normativa.');
      }
    });

  const applyPassagePreset = (preset: 'valid' | 'art27' | 'category' | 'duplicate') => {
    const boundCat = selectedBinding?.category || 'I';
    const official = selectedStation?.officialTariffsCop[boundCat] ?? 13400;

    if (preset === 'valid') {
      setPassageCategory(boundCat);
      setPassageAmount(official);
      setPassageOpId('');
      onShowToast('Escenario cargado: paso válido a tarifa oficial.');
    } else if (preset === 'art27') {
      setPassageCategory(boundCat);
      setPassageAmount(official + 4500);
      setPassageOpId('');
      onShowToast('Escenario cargado: intento de sobrecobro (+$4.500 sobre Art. 27).');
    } else if (preset === 'category') {
      const mismatchedCat: IpRevVehicleCategory = boundCat === 'I' ? 'III' : 'I';
      setPassageCategory(mismatchedCat);
      setPassageAmount(selectedStation?.officialTariffsCop[mismatchedCat] ?? official);
      setPassageOpId('');
      onShowToast(`Escenario cargado: discrepancia de categoría (${boundCat} vs ${mismatchedCat}).`);
    } else if (preset === 'duplicate') {
      const lastTx = snapshot?.transactions.find(
        (t) => t.plate === passagePlate && t.status !== 'REJECTED'
      );
      if (lastTx) {
        setPassageStationCode(lastTx.stationCode);
        setPassageCategory(lastTx.detectedCategory);
        setPassageAmount(lastTx.chargedAmountCop);
        setPassageOpId(lastTx.operatorPassageId);
        onShowToast(`Escenario cargado: reenvío del paso ${lastTx.operatorPassageId} (idempotencia / anti-passback).`);
      } else {
        onShowToast('Primero registra un paso aprobado para probar el reenvío duplicado.');
      }
    }
  };

  const handleRunReconciliation = () =>
    runAction('run-recon', async () => {
      if (!snapshot) return;
      const opTxs = snapshot.transactions.filter(
        (t) => t.operatorCode === reconOperatorCode && t.status !== 'REJECTED'
      );

      const operatorRows: IpRevOperatorSettlementRow[] = opTxs.map((tx, idx) => ({
        operatorPassageId: tx.operatorPassageId,
        stationCode: tx.stationCode,
        plate: tx.plate,
        chargedAmountCop:
          reconInjectVariance && idx === 0 ? tx.debitedAmountCop + 3200 : tx.debitedAmountCop,
        passageTimestampIso: tx.passageTimestampIso,
      }));

      if (reconInjectMissingOp) {
        const stationForOp = snapshot.stations.find((s) => s.operatorCode === reconOperatorCode);
        operatorRows.push({
          operatorPassageId: `OP-FANTASMA-${Date.now().toString(36).toUpperCase()}`,
          stationCode: stationForOp?.stationCode || 'ST-SBX-ANDES',
          plate: snapshot.bindings[0]?.plate || 'ABC123',
          chargedAmountCop: stationForOp?.officialTariffsCop.I ?? 13400,
          passageTimestampIso: new Date().toISOString(),
        });
      }

      const { report } = await ipRevBackendClient.runReconciliation({
        operatorCode: reconOperatorCode,
        cutoffDate: reconCutoffDate,
        operatorRows,
      });
      await loadSandbox();
      onShowToast(
        report.status === 'CONCILIATED'
          ? `Conciliación ${report.reconciliationId} cuadrada sin diferencias.`
          : `Conciliación ${report.reconciliationId} detectó ${report.discrepancyCount} discrepancia(s).`
      );
    });

  const handleOpenDiscrepancy = (e: React.FormEvent) => {
    e.preventDefault();
    if (!discTxId) return;
    void runAction('open-disc', async () => {
      const { discrepancy } = await ipRevBackendClient.openDiscrepancy({
        transactionId: discTxId,
        type: discType,
        claimedAmountCop: discClaimAmount ? Number(discClaimAmount) : undefined,
        description: discDescription.trim() || undefined,
      });
      setDiscClaimAmount('');
      setDiscDescription('');
      await loadSandbox();
      onShowToast(`Caso OBIP ${discrepancy.discrepancyId} abierto por ${formatCOP(discrepancy.claimedAmountCop)}.`);
    });
  };

  const handleResolveDiscrepancy = (discrepancyId: string, decision: 'APPROVE_REFUND' | 'REJECT') =>
    runAction(`resolve-${discrepancyId}`, async () => {
      const res = await ipRevBackendClient.resolveDiscrepancy(discrepancyId, { decision });
      await loadSandbox();
      if (res.refund) {
        onShowToast(
          `Devolución ${res.refund.refundId} acreditada por ${formatCOP(res.refund.amountCop)}.`
        );
      } else {
        onShowToast(`Caso ${discrepancyId} desestimado con soporte del operador.`);
      }
    });

  return (
    <section className="rounded-3xl surface-card p-6 sm:p-8 space-y-7">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5 pb-6 border-b border-white/[0.07]">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-[#B8F22C]">
            <Server className="w-4 h-4 shrink-0" />
            <span>Motor Backend de Interoperabilidad IP/REV · Colombia</span>
          </div>
          <h2 className="font-display text-2xl font-bold text-white tracking-tight">
            Consola de Integración y Sandbox IP/REV
          </h2>
          <p className="text-[13px] text-[#A0A4AD] leading-relaxed">
            Entorno de pruebas independiente sobre API autenticada en servidor, alineado a la{' '}
            <strong className="text-white">Resolución 20213040035125 de 2021</strong> y su modificación{' '}
            <strong className="text-white">Resolución 20213040051695 de 2021</strong> del Ministerio de Transporte.
            No se conecta a plataformas gubernamentales ni emite TAGs oficiales sin habilitación externa.
          </p>
        </div>

        {/* Sandbox Wallet + Reset */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
          <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] px-4 py-3 min-w-[185px]">
            <p className="text-[11px] font-medium text-[#A0A4AD]">Saldo cuenta Sandbox</p>
            <p className="font-display text-xl font-bold text-[#B8F22C] tabular-nums mt-0.5">
              {snapshot ? formatCOP(snapshot.sandboxWalletBalanceCop) : '—'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTopUpSandbox}
              disabled={busyAction !== null}
              className="min-h-[44px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] text-[13px] font-bold hover:bg-[#C6FA43] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              +$50.000
            </button>
            <button
              type="button"
              onClick={handleResetSandbox}
              disabled={busyAction !== null}
              title="Reiniciar entorno Sandbox"
              className="min-h-[44px] px-3.5 rounded-xl bg-[#24272D] border border-white/[0.08] text-white text-[13px] font-semibold hover:bg-[#2C3038] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reiniciar
            </button>
          </div>
        </div>
      </div>

      {/* Mode transparency notice */}
      <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]">
        <div className="flex items-center gap-2.5 text-[#E2E4E9]">
          <ShieldCheck className="w-4 h-4 text-[#B8F22C] shrink-0" />
          <span>
            Modo activo:{' '}
            <strong className="font-mono text-white">
              {snapshot?.environment === 'AUTHORIZED_EXTERNAL_GATEWAY'
                ? 'AUTHORIZED_EXTERNAL_GATEWAY'
                : 'INDEPENDENT_SANDBOX'}
            </strong>{' '}
            · Adaptador desacoplado listo para credenciales oficiales en variables de entorno del servidor.
          </span>
        </div>
        <button
          type="button"
          onClick={() => void loadSandbox()}
          disabled={loading || busyAction !== null}
          className="self-start sm:self-auto text-[#B8F22C] font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Sincronizar estado
        </button>
      </div>

      {errorBanner && (
        <div className="rounded-2xl bg-[#2A181A] border border-[#F05252]/35 px-4 py-3 text-[13px] text-[#FCA5A5] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{errorBanner}</span>
        </div>
      )}

      {/* Segmented Navigation */}
      <div
        role="tablist"
        aria-label="Módulos del motor IP/REV"
        className="grid grid-cols-2 md:grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-[#141619] border border-white/[0.06]"
      >
        {(
          [
            { id: 'vehicles_tags', label: '1. Vehículos y TAGs', icon: Radio },
            { id: 'passages', label: '2. Saldo y Pasos', icon: ArrowRightLeft },
            { id: 'reconciliation', label: '3. Conciliación', icon: Scale },
            { id: 'discrepancies', label: '4. Discrepancias OBIP', icon: FileCheck2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] px-3 py-2 rounded-xl text-[13px] font-semibold transition-all inline-flex items-center justify-center gap-2 cursor-pointer ${
                active
                  ? 'bg-[#B8F22C] text-[#111214] font-bold'
                  : 'text-[#A0A4AD] hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading && !snapshot ? (
        <div className="py-12 text-center text-[13px] text-[#A0A4AD]">
          Conectando con el motor backend IP/REV...
        </div>
      ) : (
        <>
          {/* TAB 1: VEHICLES & ISO 18000-63 TAGS */}
          {activeTab === 'vehicles_tags' && snapshot && (
            <div className="space-y-6">
              {/* Quick import from user's Firestore vehicles */}
              {vehicles.length > 0 && (
                <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4 space-y-2.5">
                  <p className="text-[12px] font-semibold text-white">
                    Vincular rápidamente tus vehículos registrados en TroPass al Sandbox IP/REV:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {vehicles.map((v) => {
                      const alreadyBound = snapshot.bindings.some((b) => b.plate === v.plate);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => handleSyncFromTroPass(v.id)}
                          disabled={busyAction !== null}
                          className={`min-h-[40px] px-3.5 rounded-xl text-[12px] font-semibold transition-colors cursor-pointer ${
                            alreadyBound
                              ? 'bg-[#B8F22C]/15 text-[#B8F22C] border border-[#B8F22C]/40'
                              : 'bg-[#141619] text-white border border-white/[0.08] hover:border-[#B8F22C]'
                          }`}
                        >
                          <span className="font-mono">{v.plate}</span> · Cat. {v.category}{' '}
                          {alreadyBound ? '✓ Vinculado' : '+ Vincular'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Bind Vehicle Form */}
                <form onSubmit={handleBindVehicle} className="rounded-2xl border border-white/[0.08] bg-[#141619] p-5 space-y-4">
                  <div>
                    <h3 className="text-[15px] font-bold text-white">
                      Registro y vinculación vehicular
                    </h3>
                    <p className="text-[12px] text-[#A0A4AD] mt-0.5">
                      POST /api/iprev/vehicles/bind · Asocia placa, categoría y modalidad del intermediador.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="sbx-plate" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                        Placa colombiana
                      </label>
                      <input
                        id="sbx-plate"
                        type="text"
                        required
                        maxLength={6}
                        value={bindPlate}
                        onChange={(e) => setBindPlate(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                        placeholder="ABC123"
                        className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono text-sm uppercase"
                      />
                    </div>
                    <div>
                      <label htmlFor="sbx-cat" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                        Categoría
                      </label>
                      <select
                        id="sbx-cat"
                        value={bindCategory}
                        onChange={(e) => setBindCategory(e.target.value as IpRevVehicleCategory)}
                        className="w-full min-h-[44px] px-3 rounded-xl tropass-input text-sm"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            Categoría {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 items-center">
                    <div>
                      <label htmlFor="sbx-mod" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                        Modalidad
                      </label>
                      <select
                        id="sbx-mod"
                        value={bindModality}
                        onChange={(e) => setBindModality(e.target.value as IpRevAccountModality)}
                        className="w-full min-h-[44px] px-3 rounded-xl tropass-input text-sm"
                      >
                        <option value="PREPAGO">Prepago</option>
                        <option value="POSPAGO">Pospago</option>
                      </select>
                    </div>
                    <label className="flex items-center gap-2 pt-5 text-[12px] text-[#E2E4E9] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bindAlprReady}
                        onChange={(e) => setBindAlprReady(e.target.checked)}
                        className="h-4 w-4 accent-[#B8F22C]"
                      />
                      Preparado para ALPR óptico
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={busyAction !== null || bindPlate.length < 5}
                    className="w-full min-h-[44px] rounded-xl bg-[#B8F22C] text-[#111214] text-[13px] font-bold hover:bg-[#C6FA43] disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    {busyAction === 'bind' ? 'Vinculando...' : 'Vincular vehículo en Sandbox'}
                  </button>
                </form>

                {/* Register ISO/IEC 18000-63 TAG Form */}
                <form onSubmit={handleRegisterTag} className="rounded-2xl border border-white/[0.08] bg-[#141619] p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-[15px] font-bold text-white">
                        Gestión de TAG (ISO/IEC 18000-63)
                      </h3>
                      <p className="text-[12px] text-[#A0A4AD] mt-0.5">
                        POST /api/iprev/tags/register · Valida TID/EPC y calcula CRC-16 CCITT. Solo pruebas Sandbox.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTagTidHex(`E28011${randomHex(18)}`);
                        setTagEpcHex(`3034${randomHex(20)}`);
                      }}
                      className="text-[11px] font-semibold text-[#B8F22C] hover:underline shrink-0 cursor-pointer"
                    >
                      Generar Hex
                    </button>
                  </div>

                  <div>
                    <label htmlFor="tag-plate" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Vehículo vinculado
                    </label>
                    <select
                      id="tag-plate"
                      value={tagPlate}
                      onChange={(e) => setTagPlate(e.target.value)}
                      required
                      className="w-full min-h-[44px] px-3 rounded-xl tropass-input text-sm"
                    >
                      <option value="">Selecciona una placa vinculada...</option>
                      {snapshot.bindings.map((b) => (
                        <option key={b.bindingId} value={b.plate}>
                          {b.plate} · Categoría {b.category} ({b.modality})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="tag-tid" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                        TID Hex (16–24 chars)
                      </label>
                      <input
                        id="tag-tid"
                        type="text"
                        required
                        value={tagTidHex}
                        onChange={(e) => setTagTidHex(e.target.value.toUpperCase().replace(/[^0-9A-F]/g, ''))}
                        className="w-full min-h-[44px] px-3 rounded-xl tropass-input font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="tag-epc" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                        EPC Hex (24 chars)
                      </label>
                      <input
                        id="tag-epc"
                        type="text"
                        required
                        value={tagEpcHex}
                        onChange={(e) => setTagEpcHex(e.target.value.toUpperCase().replace(/[^0-9A-F]/g, ''))}
                        className="w-full min-h-[44px] px-3 rounded-xl tropass-input font-mono text-xs"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busyAction !== null || !tagPlate}
                    className="w-full min-h-[44px] rounded-xl bg-[#B8F22C] text-[#111214] text-[13px] font-bold hover:bg-[#C6FA43] disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    {busyAction === 'register-tag' ? 'Registrando...' : 'Registrar TAG de prueba (Sandbox)'}
                  </button>
                </form>
              </div>

              {/* Active Bindings & Tags + Control Lists */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h4 className="text-[13px] font-bold text-white">
                    Vehículos vinculados ({snapshot.bindings.length})
                  </h4>
                  {snapshot.bindings.length === 0 ? (
                    <p className="text-[13px] text-[#A0A4AD] bg-[#24272D] rounded-2xl p-4">
                      Aún no has vinculado vehículos en este entorno Sandbox.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {snapshot.bindings.map((b) => (
                        <div
                          key={b.bindingId}
                          className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="font-mono text-sm font-bold text-white">
                              {b.plate}{' '}
                              <span className="font-sans font-normal text-xs text-[#A0A4AD]">
                                · Cat. {b.category} · {b.modality}
                              </span>
                            </p>
                            <p className="font-mono text-[11px] text-[#8E939E] truncate mt-0.5">
                              {b.credentialCode} · {b.serviceStatus === 'ACTIVE' ? 'Servicio activo' : 'Suspendido'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleVehicleStatus(b.plate, b.serviceStatus)}
                            disabled={busyAction !== null}
                            className="min-h-[36px] px-3 rounded-lg bg-[#141619] border border-white/[0.09] text-[12px] font-semibold text-white hover:border-[#B8F22C] shrink-0 cursor-pointer transition-colors"
                          >
                            {b.serviceStatus === 'ACTIVE' ? 'Suspender' : 'Reactivar'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[13px] font-bold text-white">
                      TAGs registrados y Listas de Control ({snapshot.tags.length})
                    </h4>
                    {controlList && (
                      <span className="font-mono text-[11px] text-[#8E939E]">
                        Secuencia #{controlList.listSequenceNumber} · +{controlList.positiveList.length} / -{controlList.negativeList.length}
                      </span>
                    )}
                  </div>
                  {snapshot.tags.length === 0 ? (
                    <p className="text-[13px] text-[#A0A4AD] bg-[#24272D] rounded-2xl p-4">
                      Registra un TAG ISO/IEC 18000-63 de prueba para generar la Lista Positiva.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {snapshot.tags.map((t) => (
                        <div key={t.tagId} className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-white">
                              {t.plate} · CRC-16 {t.crc16Hex}
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                t.listState === 'POSITIVE_LIST' ? 'text-[#B8F22C]' : 'text-[#F5B73B]'
                              }`}
                            >
                              {LIST_STATE_LABELS[t.listState]}
                            </span>
                          </div>
                          <p className="font-mono text-[11px] text-[#8E939E] break-all">
                            TID: {t.tidHex}
                          </p>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {(
                              ['POSITIVE_LIST', 'NEGATIVE_LIST', 'SUSPENDED'] as IpRevControlListState[]
                            ).map((state) => (
                              <button
                                key={state}
                                type="button"
                                disabled={busyAction !== null || t.listState === state}
                                onClick={() => handleChangeTagState(t.tagId, state)}
                                className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                                  t.listState === state
                                    ? 'bg-[#B8F22C] text-[#111214] font-bold'
                                    : 'bg-[#141619] text-white border border-white/[0.08] hover:border-[#B8F22C]'
                                }`}
                              >
                                {LIST_STATE_LABELS[state]}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: BALANCE QUERY, CHARGE VALIDATION & PASSAGE INGESTION */}
          {activeTab === 'passages' && snapshot && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-5 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[15px] font-bold text-white">
                      Consulta de saldo, validación Art. 27 y recepción de pasos (OP → INT)
                    </h3>
                    <p className="text-[12px] text-[#A0A4AD] mt-0.5">
                      Ejecuta escenarios reales contra el motor de validación tarifaria, listas de control e idempotencia.
                    </p>
                  </div>
                </div>

                {/* 1-click normative test presets */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => applyPassagePreset('valid')}
                    className="min-h-[36px] px-3 rounded-xl bg-[#24272D] border border-white/[0.07] hover:border-[#B8F22C]/50 hover:text-[#B8F22C] text-[12px] font-semibold text-white cursor-pointer transition-colors"
                  >
                    Paso válido tarifa oficial
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPassagePreset('art27')}
                    className="min-h-[36px] px-3 rounded-xl bg-[#24272D] border border-white/[0.07] hover:border-[#F5B73B]/50 hover:text-[#FCD98B] text-[12px] font-semibold text-white cursor-pointer transition-colors"
                  >
                    Probar sobrecobro Art. 27
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPassagePreset('category')}
                    className="min-h-[36px] px-3 rounded-xl bg-[#24272D] border border-white/[0.07] hover:border-[#F5B73B]/50 hover:text-[#FCD98B] text-[12px] font-semibold text-white cursor-pointer transition-colors"
                  >
                    Probar cambio de categoría
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPassagePreset('duplicate')}
                    className="min-h-[36px] px-3 rounded-xl bg-[#24272D] border border-white/[0.07] hover:border-[#F5B73B]/50 hover:text-[#FCD98B] text-[12px] font-semibold text-white cursor-pointer transition-colors"
                  >
                    Probar duplicidad anti-passback
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="pas-plate" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Vehículo vinculado
                    </label>
                    <select
                      id="pas-plate"
                      value={passagePlate}
                      onChange={(e) => {
                        const nextPlate = e.target.value;
                        setPassagePlate(nextPlate);
                        const b = snapshot.bindings.find((x) => x.plate === nextPlate);
                        if (b) {
                          setPassageCategory(b.category);
                          if (selectedStation) {
                            setPassageAmount(selectedStation.officialTariffsCop[b.category]);
                          }
                        }
                      }}
                      className="w-full min-h-[44px] px-3 rounded-xl tropass-input text-sm"
                    >
                      <option value="">Selecciona placa...</option>
                      {snapshot.bindings.map((b) => (
                        <option key={b.bindingId} value={b.plate}>
                          {b.plate} (Cat. {b.category})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="pas-station" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Estación de peaje (Sandbox)
                    </label>
                    <select
                      id="pas-station"
                      value={passageStationCode}
                      onChange={(e) => {
                        const code = e.target.value;
                        setPassageStationCode(code);
                        const st = snapshot.stations.find((s) => s.stationCode === code);
                        if (st) {
                          setPassageAmount(st.officialTariffsCop[passageCategory]);
                        }
                      }}
                      className="w-full min-h-[44px] px-3 rounded-xl tropass-input text-sm"
                    >
                      {snapshot.stations.map((s) => (
                        <option key={s.stationCode} value={s.stationCode}>
                          {s.stationName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="pas-channel" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Canal de identificación
                    </label>
                    <select
                      id="pas-channel"
                      value={passageChannel}
                      onChange={(e) => setPassageChannel(e.target.value as IpRevIdentificationChannel)}
                      className="w-full min-h-[44px] px-3 rounded-xl tropass-input text-sm"
                    >
                      <option value="RFID_ISO18000_63">RFID ISO/IEC 18000-63</option>
                      <option value="OPTICAL_ALPR_READY">Reconocimiento óptico ALPR (Futuro)</option>
                      <option value="VIRTUAL_QR_BACKUP">Respaldo credencial QR</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="pas-cat" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Categoría detectada en carril
                    </label>
                    <select
                      id="pas-cat"
                      value={passageCategory}
                      onChange={(e) => setPassageCategory(e.target.value as IpRevVehicleCategory)}
                      className="w-full min-h-[44px] px-3 rounded-xl tropass-input text-sm"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          Categoría {c}{' '}
                          {selectedStation ? `(${formatCOP(selectedStation.officialTariffsCop[c])})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="pas-amount" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Valor enviado por operador (COP)
                    </label>
                    <input
                      id="pas-amount"
                      type="number"
                      min={100}
                      step={100}
                      value={passageAmount}
                      onChange={(e) => setPassageAmount(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="pas-opid" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      ID paso operador (opcional)
                    </label>
                    <input
                      id="pas-opid"
                      type="text"
                      value={passageOpId}
                      onChange={(e) => setPassageOpId(e.target.value)}
                      placeholder="Auto-generado si vacío"
                      className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleQueryBalance}
                    disabled={busyAction !== null || !passagePlate}
                    className="min-h-[44px] px-4 rounded-xl bg-[#24272D] border border-white/[0.08] text-white text-[13px] font-semibold hover:bg-[#2C3038] disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <Wallet className="w-4 h-4 text-[#B8F22C]" />
                    Consultar saldo y elegibilidad
                  </button>
                  <button
                    type="button"
                    onClick={handleValidateOnly}
                    disabled={busyAction !== null || !passagePlate}
                    className="min-h-[44px] px-4 rounded-xl bg-[#24272D] border border-white/[0.08] text-white text-[13px] font-semibold hover:bg-[#2C3038] disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#B8F22C]" />
                    Validar cobro (sin debitar)
                  </button>
                  <button
                    type="button"
                    onClick={handleIngestPassage}
                    disabled={busyAction !== null || !passagePlate}
                    className="min-h-[44px] px-5 rounded-xl bg-[#B8F22C] text-[#111214] text-[13px] font-bold hover:bg-[#C6FA43] disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                    Recibir transacción de paso
                  </button>
                </div>

                {/* Live backend evaluation panels */}
                {(balanceResult || validationResult) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    {balanceResult && (
                      <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4 space-y-2 text-[12px]">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white">Respuesta Consulta de Saldo</span>
                          <span
                            className={`font-semibold ${
                              balanceResult.eligibleForElectronicLane ? 'text-[#B8F22C]' : 'text-[#FCA5A5]'
                            }`}
                          >
                            {balanceResult.eligibleForElectronicLane ? 'Apto carril REV' : 'No apto'}
                          </span>
                        </div>
                        <p className="text-[#A0A4AD]">
                          Disponible: <strong className="text-white">{formatCOP(balanceResult.availableBalanceCop)}</strong> ·
                          Tarifa estimada: <strong className="text-white">{formatCOP(balanceResult.estimatedTariffCop)}</strong>
                        </p>
                        <p className="text-[#A0A4AD]">
                          Estado TAG: <strong className="font-mono text-white">{balanceResult.tagListState}</strong>
                        </p>
                        <ul className="space-y-1 pt-1">
                          {balanceResult.reasonCodes.map((code) => (
                            <li key={code} className="font-mono text-[11px] text-[#E2E4E9]">
                              • {code} — {VALIDATION_CODE_LABELS[code]}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {validationResult && (
                      <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4 space-y-2 text-[12px]">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white">Dictamen de Validación de Cobro</span>
                          <span
                            className={`font-semibold inline-flex items-center gap-1 ${
                              validationResult.valid ? 'text-[#B8F22C]' : 'text-[#FCA5A5]'
                            }`}
                          >
                            {validationResult.valid ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" /> Aprobado
                              </>
                            ) : (
                              <>
                                <XCircle className="w-3.5 h-3.5" /> Rechazado
                              </>
                            )}
                          </span>
                        </div>
                        <p className="text-[#A0A4AD]">
                          Tarifa oficial Art. 27:{' '}
                          <strong className="text-white">{formatCOP(validationResult.officialTariffCop)}</strong> ·
                          Enviado: <strong className="text-white">{formatCOP(validationResult.chargedAmountCop)}</strong>
                        </p>
                        <ul className="space-y-1 pt-1">
                          {validationResult.reasonCodes.map((code) => (
                            <li key={code} className="font-mono text-[11px] text-[#E2E4E9]">
                              • {code} — {VALIDATION_CODE_LABELS[code]}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Received Passage Transactions Table */}
              <div className="space-y-3">
                <h4 className="text-[13px] font-bold text-white">
                  Transacciones de paso recibidas ({snapshot.transactions.length})
                </h4>
                {snapshot.transactions.length === 0 ? (
                  <p className="text-[13px] text-[#A0A4AD] bg-[#24272D] rounded-2xl p-4">
                    Aún no se han recibido pasos en el Sandbox. Vincula un vehículo y un TAG, luego envía un paso.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {snapshot.transactions.slice(0, 10).map((tx) => (
                      <div
                        key={tx.transactionId}
                        className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-[13px] font-bold text-white">
                            {tx.stationName} · <span className="font-mono">{tx.plate}</span> (Cat. {tx.detectedCategory})
                          </p>
                          <p className="font-mono text-[11px] text-[#8E939E] break-all">
                            {tx.operatorPassageId} · {tx.channel} · {tx.validationCodes.join(', ')}
                          </p>
                        </div>
                        <div className="text-left sm:text-right shrink-0">
                          <p className="font-display text-sm font-bold text-white tabular-nums">
                            Debitado: {formatCOP(tx.debitedAmountCop)}
                          </p>
                          <p
                            className={`text-[11px] font-semibold ${
                              tx.status === 'APPROVED'
                                ? 'text-[#B8F22C]'
                                : tx.status === 'REFUNDED'
                                ? 'text-[#E2E4E9]'
                                : tx.status === 'DISPUTED'
                                ? 'text-[#F5B73B]'
                                : 'text-[#FCA5A5]'
                            }`}
                          >
                            {tx.status} · Tarifa oficial {formatCOP(tx.officialTariffCop)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: FINANCIAL RECONCILIATION */}
          {activeTab === 'reconciliation' && snapshot && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-5 space-y-4">
                <div>
                  <h3 className="text-[15px] font-bold text-white">
                    Conciliación financiera periódica (Anexo 2 — OP vs INT)
                  </h3>
                  <p className="text-[12px] text-[#A0A4AD] mt-0.5">
                    POST /api/iprev/reconciliation/run · Cruza el archivo de liquidación del Operador contra los pasos aprobados en TroPass.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="rec-op" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Operador de peaje
                    </label>
                    <select
                      id="rec-op"
                      value={reconOperatorCode}
                      onChange={(e) => setReconOperatorCode(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl tropass-input text-sm"
                    >
                      {uniqueOperators.map((op) => (
                        <option key={op.code} value={op.code}>
                          {op.name} ({op.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="rec-date" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Fecha de corte
                    </label>
                    <input
                      id="rec-date"
                      type="date"
                      value={reconCutoffDate}
                      onChange={(e) => setReconCutoffDate(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input text-sm"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-5 text-[12px] text-[#E2E4E9]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reconInjectVariance}
                      onChange={(e) => setReconInjectVariance(e.target.checked)}
                      className="h-4 w-4 accent-[#B8F22C]"
                    />
                    Inyectar diferencia de tarifa (+$3.200) en archivo del operador
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reconInjectMissingOp}
                      onChange={(e) => setReconInjectMissingOp(e.target.checked)}
                      className="h-4 w-4 accent-[#B8F22C]"
                    />
                    Inyectar paso fantasma no registrado en TroPass
                  </label>
                </div>

                <button
                  type="button"
                  onClick={handleRunReconciliation}
                  disabled={busyAction !== null}
                  className="min-h-[44px] px-5 rounded-xl bg-[#B8F22C] text-[#111214] text-[13px] font-bold hover:bg-[#C6FA43] disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Scale className="w-4 h-4" />
                  {busyAction === 'run-recon' ? 'Ejecutando cruce...' : 'Ejecutar conciliación financiera'}
                </button>
              </div>

              <div className="space-y-3">
                <h4 className="text-[13px] font-bold text-white">
                  Reportes de conciliación ({snapshot.reconciliations.length})
                </h4>
                {snapshot.reconciliations.length === 0 ? (
                  <p className="text-[13px] text-[#A0A4AD] bg-[#24272D] rounded-2xl p-4">
                    Ejecuta una conciliación después de recibir al menos un paso aprobado para inspeccionar el cruce OP vs INT.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {snapshot.reconciliations.slice(0, 5).map((rep) => (
                      <div key={rep.reconciliationId} className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-5 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="font-mono text-xs font-bold text-white">
                              {rep.reconciliationId} · {rep.operatorCode} · Corte {rep.cutoffDate}
                            </p>
                            <p className="text-[12px] text-[#A0A4AD] mt-0.5">
                              Coincidencias: {rep.matchedCount} · Discrepancias: {rep.discrepancyCount} · Neto a dispersar:{' '}
                              <strong className="text-white">{formatCOP(rep.netSettlementPayableCop)}</strong>
                            </p>
                          </div>
                          <span
                            className={`text-[12px] font-semibold ${
                              rep.status === 'CONCILIATED' ? 'text-[#B8F22C]' : 'text-[#F5B73B]'
                            }`}
                          >
                            {rep.status === 'CONCILIATED' ? 'Conciliado exacto' : 'Con discrepancias'}
                          </span>
                        </div>

                        {rep.items.length > 0 && (
                          <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
                            {rep.items.map((item, i) => (
                              <div
                                key={`${item.operatorPassageId}-${i}`}
                                className="rounded-xl bg-[#141619] border border-white/[0.06] px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]"
                              >
                                <div className="min-w-0">
                                  <p className="font-mono font-semibold text-white truncate">
                                    {item.operatorPassageId} · {item.plate}
                                  </p>
                                  <p className="text-[11px] text-[#A0A4AD]">{item.suggestedAction}</p>
                                </div>
                                <div className="text-left sm:text-right shrink-0">
                                  <p className="font-mono text-[11px] font-bold text-[#B8F22C]">
                                    {item.matchStatus}
                                  </p>
                                  <p className="text-[11px] text-[#A0A4AD] tabular-nums">
                                    OP {formatCOP(item.operatorAmountCop)} vs INT {formatCOP(item.intermediaryAmountCop)}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: DISCREPANCIES & REFUNDS (OBIP / PQRS) */}
          {activeTab === 'discrepancies' && snapshot && (
            <div className="space-y-6">
              <form onSubmit={handleOpenDiscrepancy} className="rounded-2xl border border-white/[0.08] bg-[#141619] p-5 space-y-4">
                <div>
                  <h3 className="text-[15px] font-bold text-white">
                    Gestión de discrepancias y devoluciones (Anexo 4 OBIP / PQRS)
                  </h3>
                  <p className="text-[12px] text-[#A0A4AD] mt-0.5">
                    POST /api/iprev/discrepancies · Abre reclamación sobre un paso debitado y ejecuta reintegro atómico al titular.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="disc-tx" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Transacción debitada
                    </label>
                    <select
                      id="disc-tx"
                      required
                      value={discTxId}
                      onChange={(e) => setDiscTxId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl tropass-input text-sm"
                    >
                      <option value="">Selecciona una transacción aprobada...</option>
                      {refundableTransactions.map((tx) => (
                        <option key={tx.transactionId} value={tx.transactionId}>
                          {tx.plate} · {tx.stationName} · {formatCOP(tx.debitedAmountCop)} ({tx.operatorPassageId})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="disc-type" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Causal OBIP
                    </label>
                    <select
                      id="disc-type"
                      value={discType}
                      onChange={(e) => setDiscType(e.target.value as IpRevDiscrepancyType)}
                      className="w-full min-h-[44px] px-3 rounded-xl tropass-input text-sm"
                    >
                      {(Object.keys(DISCREPANCY_LABELS) as IpRevDiscrepancyType[]).map((k) => (
                        <option key={k} value={k}>
                          {DISCREPANCY_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="disc-amt" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Monto reclamado (opcional)
                    </label>
                    <input
                      id="disc-amt"
                      type="number"
                      min={100}
                      step={100}
                      value={discClaimAmount}
                      onChange={(e) => setDiscClaimAmount(e.target.value)}
                      placeholder="Total debitado"
                      className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="disc-desc" className="block text-[12px] font-semibold text-[#E2E4E9] mb-1">
                      Detalle de soporte PQRS
                    </label>
                    <input
                      id="disc-desc"
                      type="text"
                      maxLength={240}
                      value={discDescription}
                      onChange={(e) => setDiscDescription(e.target.value)}
                      placeholder="Ej. Lectura duplicada en carril electrónico 02"
                      className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input text-sm"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busyAction !== null || !discTxId}
                  className="min-h-[44px] px-5 rounded-xl bg-[#B8F22C] text-[#111214] text-[13px] font-bold hover:bg-[#C6FA43] disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <ShieldAlert className="w-4 h-4" />
                  {busyAction === 'open-disc' ? 'Radicando...' : 'Radicar discrepancia OBIP'}
                </button>
              </form>

              <div className="space-y-3">
                <h4 className="text-[13px] font-bold text-white">
                  Casos de discrepancia y devoluciones ({snapshot.discrepancies.length})
                </h4>
                {snapshot.discrepancies.length === 0 ? (
                  <p className="text-[13px] text-[#A0A4AD] bg-[#24272D] rounded-2xl p-4">
                    No hay casos abiertos. Selecciona una transacción aprobada arriba para probar el flujo completo de devolución.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {snapshot.discrepancies.map((d) => (
                      <div key={d.discrepancyId} className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4 space-y-2.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="font-mono text-xs font-bold text-white">
                              {d.discrepancyId} · {d.plate} · {DISCREPANCY_LABELS[d.type]}
                            </p>
                            <p className="text-[12px] text-[#A0A4AD] mt-0.5">
                              {d.stationName} · Reclamado:{' '}
                              <strong className="text-white">{formatCOP(d.claimedAmountCop)}</strong>
                              {d.refundId ? (
                                <>
                                  {' '}· Acreditado{' '}
                                  <strong className="font-mono text-[#B8F22C]">{d.refundId}</strong>
                                </>
                              ) : null}
                            </p>
                          </div>
                          <span
                            className={`text-[12px] font-semibold ${
                              d.status === 'RESOLVED_REFUNDED'
                                ? 'text-[#B8F22C]'
                                : d.status === 'RESOLVED_REJECTED'
                                ? 'text-[#8E939E]'
                                : 'text-[#F5B73B]'
                            }`}
                          >
                            {d.status}
                          </span>
                        </div>

                        <p className="text-[12px] text-[#E2E4E9]">{d.description}</p>
                        {d.resolutionNotes && (
                          <p className="text-[11px] text-[#A0A4AD]">Resolución: {d.resolutionNotes}</p>
                        )}

                        {(d.status === 'OPEN' || d.status === 'UNDER_REVIEW') && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleResolveDiscrepancy(d.discrepancyId, 'APPROVE_REFUND')}
                              className="min-h-[38px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] text-[12px] font-bold hover:bg-[#C6FA43] cursor-pointer transition-colors"
                            >
                              Aprobar devolución ({formatCOP(d.claimedAmountCop)})
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleResolveDiscrepancy(d.discrepancyId, 'REJECT')}
                              className="min-h-[38px] px-4 rounded-xl bg-[#2A181A] border border-[#F05252]/35 text-[#FCA5A5] text-[12px] font-semibold hover:bg-[#3A1F22] cursor-pointer transition-colors"
                            >
                              Desestimar caso
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Normative Reference & API Catalog Footer */}
      <div className="pt-6 border-t border-white/[0.07] space-y-5">
        <div className="flex items-center gap-2 text-[13px] font-bold text-white">
          <Layers className="w-4 h-4 text-[#B8F22C]" />
          <span>Cobertura normativa y contratos REST activos en backend</span>
        </div>

        {snapshot && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {snapshot.normativeReferences.map((ref) => (
              <div key={ref.resolution} className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4 space-y-2">
                <p className="text-[13px] font-bold text-white">{ref.resolution}</p>
                <p className="text-[12px] text-[#A0A4AD] leading-relaxed">{ref.scope}</p>
                <ul className="space-y-1 pt-1">
                  {ref.annexesCovered.map((item) => (
                    <li key={item} className="text-[11px] text-[#E2E4E9]">
                      • {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {ENDPOINT_CATALOG.map((ep) => (
            <div key={ep.path} className="rounded-xl bg-[#24272D] border border-white/[0.06] px-3.5 py-2.5 space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold text-[#B8F22C]">{ep.method}</span>
              </div>
              <p className="font-mono text-[11px] text-white break-all">{ep.path}</p>
              <p className="text-[11px] text-[#A0A4AD]">{ep.domain}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
