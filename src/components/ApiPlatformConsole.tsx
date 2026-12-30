import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FileJson,
  KeyRound,
  Link2,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  Webhook,
} from 'lucide-react';
import { useTroPass } from '../context/TroPassContext';
import {
  v1ApiClient,
  type V1ApiKeyRecord,
  type V1AuditLogRecord,
  type V1AuthMeResponse,
  type V1BalanceResponse,
  type V1JwtTokenResponse,
  type V1NoMeLavoMobilitySummary,
  type V1OpenApiDoc,
  type V1PartnerLinkRecord,
  type V1WebhookDelivery,
  type V1WebhookSubscription,
} from '../services/api/v1Client';
import { formatCOP } from '../types/tropass';

type ConsoleTab = 'api' | 'keys' | 'webhooks' | 'nomelavo' | 'audit';

interface ApiPlatformConsoleProps {
  onShowToast: (msg: string) => void;
}

export function ApiPlatformConsole({ onShowToast }: ApiPlatformConsoleProps) {
  const { vehicles: appVehicles } = useTroPass();

  const [tab, setTab] = useState<ConsoleTab>('api');
  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Auth & OpenAPI state
  const [authMe, setAuthMe] = useState<V1AuthMeResponse | null>(null);
  const [balance, setBalance] = useState<V1BalanceResponse | null>(null);
  const [openApiDoc, setOpenApiDoc] = useState<V1OpenApiDoc | null>(null);
  const [issuedJwt, setIssuedJwt] = useState<V1JwtTokenResponse | null>(null);
  const [jwtVerifiedMsg, setJwtVerifiedMsg] = useState<string | null>(null);
  const [v1Vehicles, setV1Vehicles] = useState<
    { id: number; plate: string; brand: string; model: string; category: string }[]
  >([]);
  const [v1Tolls, setV1Tolls] = useState<{ stationCode: string; name: string }[]>([]);

  // API Keys state
  const [apiKeysList, setApiKeysList] = useState<V1ApiKeyRecord[]>([]);
  const [newKeyName, setNewKeyName] = useState('Integración No Me Lavo');
  const [newKeyPartner, setNewKeyPartner] = useState<'no-me-lavo' | 'enterprise'>('no-me-lavo');
  const [revealedApiKey, setRevealedApiKey] = useState<string | null>(null);

  // Webhooks state
  const [webhooksList, setWebhooksList] = useState<V1WebhookSubscription[]>([]);
  const [deliveries, setDeliveries] = useState<V1WebhookDelivery[]>([]);
  const [supportedEvents, setSupportedEvents] = useState<string[]>([]);
  const [whName, setWhName] = useState('Webhook Eventos No Me Lavo');
  const [whUrl, setWhUrl] = useState('https://api.nomelavo.example/webhooks/tropass');
  const [whPartner, setWhPartner] = useState<'no-me-lavo' | 'enterprise'>('no-me-lavo');
  const [selectedEvents, setSelectedEvents] = useState<string[]>([
    'toll.charged',
    'wallet.recharged',
    'partner.nomelavo.linked',
  ]);
  const [revealedWebhookSecret, setRevealedWebhookSecret] = useState<string | null>(null);

  // No Me Lavo Partner state
  const [partnerLinks, setPartnerLinks] = useState<V1PartnerLinkRecord[]>([]);
  const [mobilitySummary, setMobilitySummary] = useState<V1NoMeLavoMobilitySummary | null>(null);
  const [nmlCustomerRef, setNmlCustomerRef] = useState('nml_cust_10492');
  const [nmlVehicleRef, setNmlVehicleRef] = useState('nml_veh_8831');
  const [nmlPlate, setNmlPlate] = useState(appVehicles[0]?.plate || 'KLM482');
  const [nmlBenefitCop, setNmlBenefitCop] = useState(5000);

  // Audit logs state
  const [auditList, setAuditList] = useState<V1AuditLogRecord[]>([]);

  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (appVehicles[0]?.plate && nmlPlate === 'KLM482') {
      setNmlPlate(appVehicles[0].plate);
    }
  }, [appVehicles, nmlPlate]);

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      onShowToast('No se pudo copiar al portapapeles.');
    }
  };

  const loadCoreData = useCallback(async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const [me, bal, spec, vehRes, tollsRes] = await Promise.all([
        v1ApiClient.getAuthMe(),
        v1ApiClient.getBalance(),
        v1ApiClient.getOpenApiSpec(),
        v1ApiClient.getVehicles(),
        v1ApiClient.getTolls(),
      ]);
      setAuthMe(me);
      setBalance(bal);
      setOpenApiDoc(spec);
      setV1Vehicles(vehRes.vehicles);
      setV1Tolls(tollsRes.tolls);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo consultar la API v1.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTabData = useCallback(
    async (activeTab: ConsoleTab) => {
      setErrorBanner(null);
      try {
        if (activeTab === 'api') {
          await loadCoreData();
        } else if (activeTab === 'keys') {
          const res = await v1ApiClient.listApiKeys();
          setApiKeysList(res.apiKeys);
        } else if (activeTab === 'webhooks') {
          const res = await v1ApiClient.listWebhooks();
          setWebhooksList(res.subscriptions);
          setDeliveries(res.deliveries);
          setSupportedEvents(res.supportedEvents);
        } else if (activeTab === 'nomelavo') {
          const [linksRes, summaryRes] = await Promise.all([
            v1ApiClient.listNoMeLavoLinks(),
            v1ApiClient.getNoMeLavoMobilitySummary(),
          ]);
          setPartnerLinks(linksRes.links);
          setMobilitySummary(summaryRes);
        } else if (activeTab === 'audit') {
          const res = await v1ApiClient.listAuditLogs(30);
          setAuditList(res.auditLogs);
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Error consultando el servicio.');
      }
    },
    [loadCoreData]
  );

  useEffect(() => {
    void loadTabData(tab);
  }, [tab, loadTabData]);

  const handleIssueJwt = async () => {
    setErrorBanner(null);
    try {
      const tokenRes = await v1ApiClient.issueJwtToken(3600);
      setIssuedJwt(tokenRes);
      const verified = await v1ApiClient.getAuthMe({ jwt: tokenRes.accessToken });
      setJwtVerifiedMsg(
        `JWT verificado (${verified.authType}) · rol ${verified.role} · ${verified.scopes.length} permisos`
      );
      onShowToast('Token JWT HS256 emitido y verificado contra /api/v1/auth/me.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo emitir el JWT.');
    }
  };

  const handleQuickApiTestFlow = async () => {
    setErrorBanner(null);
    try {
      let targetVehicleId = v1Vehicles[0]?.id;
      if (!targetVehicleId) {
        const plateToRegister = appVehicles[0]?.plate || 'TRV482';
        const created = await v1ApiClient.registerVehicle({
          plate: plateToRegister,
          brand: appVehicles[0]?.brand || 'Mazda',
          model: appVehicles[0]?.model || 'CX-30',
          category: 'I',
        });
        targetVehicleId = created.vehicle.id;
      }
      await v1ApiClient.recharge(50000, 'ONEPAY');
      if (v1Tolls[0] && targetVehicleId) {
        await v1ApiClient.chargeToll(targetVehicleId, v1Tolls[0].stationCode);
      }
      await loadCoreData();
      onShowToast('Flujo completo probado: vehículo, recarga y cobro de peaje registrados en API v1.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Error ejecutando prueba de flujo.');
    }
  };

  const handleDownloadOpenApi = () => {
    if (!openApiDoc) return;
    const blob = new Blob([JSON.stringify(openApiDoc, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tropass-openapi-v1.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    try {
      const created = await v1ApiClient.createApiKey({
        name: newKeyName,
        partnerSlug: newKeyPartner,
        expiresInDays: 180,
      });
      setRevealedApiKey(created.secretKeyOnce);
      setApiKeysList((prev) => [created.apiKey, ...prev]);
      onShowToast('Clave API generada. Cópiala ahora; solo se muestra una vez.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo crear la clave API.');
    }
  };

  const handleRevokeApiKey = async (id: number) => {
    setErrorBanner(null);
    try {
      await v1ApiClient.revokeApiKey(id);
      setApiKeysList((prev) =>
        prev.map((k) => (k.id === id ? { ...k, status: 'REVOKED' } : k))
      );
      onShowToast('Clave API revocada inmediatamente.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo revocar la clave.');
    }
  };

  const handleToggleEvent = (ev: string) => {
    setSelectedEvents((prev) =>
      prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]
    );
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    try {
      const created = await v1ApiClient.createWebhook({
        name: whName,
        partnerSlug: whPartner,
        targetUrl: whUrl,
        events: selectedEvents.length > 0 ? selectedEvents : ['toll.charged'],
      });
      setRevealedWebhookSecret(created.signingSecretOnce);
      setWebhooksList((prev) => [created.subscription, ...prev]);
      onShowToast('Suscripción webhook HTTPS creada con firma HMAC-SHA256.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo registrar el webhook.');
    }
  };

  const handleTestWebhook = async (id: number) => {
    setErrorBanner(null);
    try {
      const res = await v1ApiClient.testWebhook(id);
      setDeliveries((prev) => [res.delivery, ...prev]);
      onShowToast(`Evento de prueba firmado (${res.delivery.eventId}) registrado.`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Error al probar el webhook.');
    }
  };

  const handleDeleteWebhook = async (id: number) => {
    setErrorBanner(null);
    try {
      await v1ApiClient.deleteWebhook(id);
      setWebhooksList((prev) => prev.filter((s) => s.id !== id));
      onShowToast('Suscripción webhook eliminada.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo eliminar el webhook.');
    }
  };

  const handleCreateNoMeLavoLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    try {
      await v1ApiClient.upsertNoMeLavoLink({
        externalCustomerRef: nmlCustomerRef,
        externalVehicleRef: nmlVehicleRef || undefined,
        plate: nmlPlate,
        consentScopes: ['mobility.status', 'credential.eligibility', 'wash.benefits'],
      });
      const [linksRes, summaryRes] = await Promise.all([
        v1ApiClient.listNoMeLavoLinks(),
        v1ApiClient.getNoMeLavoMobilitySummary(),
      ]);
      setPartnerLinks(linksRes.links);
      setMobilitySummary(summaryRes);
      onShowToast(`Vínculo desacoplado creado con No Me Lavo para placa ${nmlPlate.toUpperCase()}.`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo crear el vínculo.');
    }
  };

  const handleSimulateNoMeLavoEvent = async () => {
    setErrorBanner(null);
    try {
      const res = await v1ApiClient.sendNoMeLavoEvent({
        eventId: `nml_evt_${Date.now().toString(36)}`,
        eventType: 'wash.completed',
        externalCustomerRef: nmlCustomerRef,
        plate: nmlPlate,
        benefitCreditCop: nmlBenefitCop,
        note: 'Beneficio de movilidad acreditado tras servicio completado en No Me Lavo',
      });
      onShowToast(
        `Evento No Me Lavo procesado (${res.referenceCode}). Saldo actualizado en API v1.`
      );
      await loadTabData('nomelavo');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Error procesando evento externo.');
    }
  };

  const handleRevokeLink = async (id: number) => {
    setErrorBanner(null);
    try {
      await v1ApiClient.revokeNoMeLavoLink(id);
      await loadTabData('nomelavo');
      onShowToast('Vínculo con No Me Lavo revocado.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'No se pudo revocar el vínculo.');
    }
  };

  const openApiEndpoints = openApiDoc
    ? Object.entries(openApiDoc.paths).flatMap(([path, methods]) =>
        Object.entries(methods).map(([method, spec]) => ({
          method: method.toUpperCase(),
          path,
          summary: spec.summary || '',
          tag: spec.tags?.[0] || 'General',
        }))
      )
    : [];

  return (
    <section className="rounded-3xl surface-card p-6 sm:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-white/[0.07] pb-5">
        <div>
          <p className="text-xs font-semibold text-[#B8F22C]">
            API REST Versionada · /api/v1 · OpenAPI 3.1
          </p>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white mt-1">
            Plataforma API, Seguridad e Integración No Me Lavo
          </h2>
          <p className="text-xs sm:text-sm text-[#A0A4AD] mt-1 max-w-2xl">
            Autenticación JWT HS256, claves API empresariales con permisos granulares, webhooks
            firmados HMAC-SHA256, registros de auditoría y puente desacoplado sin bases de datos
            compartidas.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadTabData(tab)}
          disabled={loading}
          className="self-start min-h-[42px] px-3.5 rounded-xl bg-[#24272D] border border-white/[0.08] hover:bg-[#2C3038] text-xs font-semibold text-white inline-flex items-center gap-2 transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#B8F22C] ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {/* Segmented Navigation */}
      <div
        role="tablist"
        aria-label="Secciones de la API TroPass v1"
        className="flex flex-wrap gap-1.5 bg-[#141619] border border-white/[0.06] p-1.5 rounded-2xl"
      >
        {(
          [
            { id: 'api', label: 'API y OpenAPI', icon: FileJson },
            { id: 'keys', label: 'Claves API', icon: KeyRound },
            { id: 'webhooks', label: 'Webhooks', icon: Webhook },
            { id: 'nomelavo', label: 'No Me Lavo', icon: Link2 },
            { id: 'audit', label: 'Auditoría', icon: Shield },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer ${
                active
                  ? 'bg-[#B8F22C] text-[#111214] font-bold'
                  : 'text-[#A0A4AD] hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {errorBanner && (
        <div
          role="alert"
          className="rounded-2xl bg-[#2A181A] border border-[#F05252]/35 px-4 py-3 text-xs font-medium text-[#FCA5A5]"
        >
          {errorBanner}
        </div>
      )}

      {/* TAB 1: API & OPENAPI */}
      {tab === 'api' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4">
              <p className="text-[11px] font-medium text-[#A0A4AD]">Rol y permisos activos</p>
              <p className="font-display text-lg font-bold text-white mt-1 capitalize">
                {authMe?.role || 'user'}
              </p>
              <p className="text-xs text-[#A0A4AD] mt-1 font-mono tabular-nums">
                {authMe?.scopes.length ?? 0} permisos habilitados
              </p>
            </div>
            <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4">
              <p className="text-[11px] font-medium text-[#A0A4AD]">Saldo en backend v1</p>
              <p className="font-mono tabular-nums text-lg font-bold text-[#B8F22C] mt-1">
                {formatCOP(balance?.walletBalanceCop ?? 0)}
              </p>
              <p className="text-xs text-[#A0A4AD] mt-1">
                {v1Vehicles.length} vehículo(s) · {v1Tolls.length} peajes en catálogo
              </p>
            </div>
            <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-4">
              <p className="text-[11px] font-medium text-[#A0A4AD]">Especificación OpenAPI</p>
              <p className="font-mono tabular-nums text-lg font-bold text-white mt-1">
                v{openApiDoc?.openapi || '3.1.0'}
              </p>
              <p className="text-xs text-[#A0A4AD] mt-1">
                {openApiEndpoints.length} operaciones documentadas
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleIssueJwt}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#24272D] border border-white/[0.09] text-white text-xs font-semibold hover:bg-[#2C3038] transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <Code2 className="w-4 h-4 text-[#B8F22C]" />
              Emitir y verificar JWT TroPass
            </button>

            <button
              type="button"
              onClick={handleQuickApiTestFlow}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Probar recarga y cobro de peaje (API v1)
            </button>

            <button
              type="button"
              onClick={handleDownloadOpenApi}
              disabled={!openApiDoc}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-white/[0.09] bg-[#141619] text-white text-xs font-semibold hover:bg-[#24272D] transition-colors inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-[#B8F22C]" />
              Descargar openapi.json
            </button>
          </div>

          {issuedJwt && (
            <div className="rounded-2xl border border-[#B8F22C]/35 bg-[#B8F22C]/[0.08] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#B8F22C]">
                  JWT TroPass activo (HS256 · expira{' '}
                  {new Date(issuedJwt.expiresAt).toLocaleTimeString('es-CO')})
                </p>
                <button
                  type="button"
                  onClick={() => void copyText('jwt', issuedJwt.accessToken)}
                  className="text-xs font-semibold text-white hover:text-[#B8F22C] inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === 'jwt' ? <Check className="w-3.5 h-3.5 text-[#B8F22C]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === 'jwt' ? 'Copiado' : 'Copiar JWT'}
                </button>
              </div>
              <p className="font-mono text-[11px] text-[#E2E4E9] break-all bg-[#141619] rounded-xl p-2.5 border border-white/[0.08]">
                {issuedJwt.accessToken}
              </p>
              {jwtVerifiedMsg && <p className="text-xs text-[#B8F22C] font-medium">{jwtVerifiedMsg}</p>}
            </div>
          )}

          {/* OpenAPI Operations Directory */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-white">
                Endpoints versionados (/api/v1)
              </h3>
              <a
                href="/api/v1/openapi.json"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-[#B8F22C] hover:underline"
              >
                Abrir JSON OpenAPI →
              </a>
            </div>
            <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] max-h-72 overflow-y-auto bg-[#141619]">
              {openApiEndpoints.map((ep) => (
                <div
                  key={`${ep.method}-${ep.path}`}
                  className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[10px] font-bold w-14 shrink-0 text-[#B8F22C]">
                      {ep.method}
                    </span>
                    <span className="font-mono text-white truncate">/api/v1{ep.path}</span>
                  </div>
                  <span className="text-[#8E939E] truncate sm:text-right">{ep.summary}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ENTERPRISE API KEYS */}
      {tab === 'keys' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateApiKey}
            className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
          >
            <div className="md:col-span-5">
              <label htmlFor="v1-key-name" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                Nombre de la clave API
              </label>
              <input
                id="v1-key-name"
                type="text"
                required
                minLength={3}
                maxLength={80}
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input text-sm"
              />
            </div>
            <div className="md:col-span-4">
              <label htmlFor="v1-key-partner" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                Perfil de permisos
              </label>
              <select
                id="v1-key-partner"
                value={newKeyPartner}
                onChange={(e) => setNewKeyPartner(e.target.value as 'no-me-lavo' | 'enterprise')}
                className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input text-sm"
              >
                <option value="no-me-lavo">Aliado No Me Lavo (scopes mínimos)</option>
                <option value="enterprise">Empresarial (lectura flota y saldos)</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <button
                type="submit"
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] transition-colors cursor-pointer"
              >
                Generar clave API
              </button>
            </div>
          </form>

          {revealedApiKey && (
            <div className="rounded-2xl border border-[#F5B73B]/40 bg-[#272215] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#FCD98B]">
                  Guarda esta clave ahora — TroPass solo almacena su hash SHA-256
                </p>
                <button
                  type="button"
                  onClick={() => void copyText('apikey', revealedApiKey)}
                  className="text-xs font-semibold text-white hover:text-[#B8F22C] inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === 'apikey' ? <Check className="w-3.5 h-3.5 text-[#B8F22C]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === 'apikey' ? 'Copiada' : 'Copiar clave'}
                </button>
              </div>
              <p className="font-mono text-xs text-white break-all bg-[#141619] rounded-xl p-2.5 border border-[#F5B73B]/30">
                {revealedApiKey}
              </p>
            </div>
          )}

          <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-[#141619]">
            {apiKeysList.length === 0 ? (
              <p className="p-5 text-xs text-[#A0A4AD]">
                Aún no has emitido claves API empresariales o de aliados.
              </p>
            ) : (
              apiKeysList.map((key) => (
                <div
                  key={key.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-white">{key.name}</p>
                      <span
                        className={`text-[11px] font-semibold ${
                          key.status === 'ACTIVE' ? 'text-[#B8F22C]' : 'text-[#707580]'
                        }`}
                      >
                        · {key.status === 'ACTIVE' ? 'Activa' : 'Revocada'}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-[#8E939E]">
                      {key.keyPrefix}•••••••• · {key.scopes.length} scopes
                      {key.partnerSlug ? ` · socio: ${key.partnerSlug}` : ''}
                    </p>
                  </div>
                  {key.status === 'ACTIVE' && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeApiKey(key.id)}
                      className="self-start sm:self-auto min-h-[38px] px-3 rounded-xl border border-[#F05252]/35 bg-[#2A181A] text-[#FCA5A5] hover:bg-[#3A1F22] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Revocar
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: WEBHOOKS */}
      {tab === 'webhooks' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateWebhook} className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-4">
                <label htmlFor="wh-name" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                  Nombre
                </label>
                <input
                  id="wh-name"
                  type="text"
                  required
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input text-sm"
                />
              </div>
              <div className="md:col-span-5">
                <label htmlFor="wh-url" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                  URL destino HTTPS
                </label>
                <input
                  id="wh-url"
                  type="url"
                  required
                  value={whUrl}
                  onChange={(e) => setWhUrl(e.target.value)}
                  placeholder="https://api.aliado.com/webhooks/tropass"
                  className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono text-xs"
                />
              </div>
              <div className="md:col-span-3">
                <label htmlFor="wh-partner" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                  Canal
                </label>
                <select
                  id="wh-partner"
                  value={whPartner}
                  onChange={(e) => setWhPartner(e.target.value as 'no-me-lavo' | 'enterprise')}
                  className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input text-sm"
                >
                  <option value="no-me-lavo">No Me Lavo</option>
                  <option value="enterprise">Empresarial</option>
                </select>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#E2E4E9] mb-2">Eventos suscritos</p>
              <div className="flex flex-wrap gap-2">
                {(supportedEvents.length > 0
                  ? supportedEvents
                  : [
                      'vehicle.registered',
                      'credential.updated',
                      'wallet.recharged',
                      'toll.charged',
                      'partner.nomelavo.linked',
                      'partner.nomelavo.event_received',
                    ]
                ).map((ev) => {
                  const checked = selectedEvents.includes(ev);
                  return (
                    <button
                      key={ev}
                      type="button"
                      onClick={() => handleToggleEvent(ev)}
                      className={`px-3 py-1.5 rounded-lg font-mono text-[11px] font-semibold border transition-colors cursor-pointer ${
                        checked
                          ? 'bg-[#B8F22C] text-[#111214] border-[#B8F22C]'
                          : 'bg-[#141619] text-[#A0A4AD] border-white/[0.08] hover:text-white'
                      }`}
                    >
                      {ev}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] cursor-pointer transition-colors"
            >
              Registrar webhook HTTPS
            </button>
          </form>

          {revealedWebhookSecret && (
            <div className="rounded-2xl border border-[#B8F22C]/35 bg-[#B8F22C]/[0.08] p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#B8F22C]">
                  Secreto de firma HMAC-SHA256 (encabezado X-TroPass-Signature)
                </p>
                <button
                  type="button"
                  onClick={() => void copyText('whsec', revealedWebhookSecret)}
                  className="text-xs font-semibold text-white hover:text-[#B8F22C] inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedId === 'whsec' ? <Check className="w-3.5 h-3.5 text-[#B8F22C]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === 'whsec' ? 'Copiado' : 'Copiar'}
                </button>
              </div>
              <p className="font-mono text-xs text-white break-all">{revealedWebhookSecret}</p>
            </div>
          )}

          <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-[#141619]">
            {webhooksList.length === 0 ? (
              <p className="p-5 text-xs text-[#A0A4AD]">
                No hay endpoints webhook registrados todavía.
              </p>
            ) : (
              webhooksList.map((sub) => (
                <div
                  key={sub.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-white">{sub.name}</p>
                    <p className="font-mono text-xs text-[#A0A4AD] truncate">{sub.targetUrl}</p>
                    <p className="font-mono text-[11px] text-[#7E838F]">
                      Firma {sub.signingSecretHint} · {sub.events.join(', ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTestWebhook(sub.id)}
                      className="min-h-[38px] px-3 rounded-xl bg-[#24272D] border border-white/[0.08] hover:bg-[#2C3038] text-xs font-semibold text-white cursor-pointer transition-colors"
                    >
                      Probar firma
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteWebhook(sub.id)}
                      className="min-h-[38px] px-3 rounded-xl border border-[#F05252]/35 bg-[#2A181A] text-[#FCA5A5] hover:bg-[#3A1F22] text-xs font-semibold cursor-pointer transition-colors"
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {deliveries.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-white">
                Entregas recientes firmadas ({deliveries.length})
              </h3>
              <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-[#141619] max-h-56 overflow-y-auto">
                {deliveries.map((d) => (
                  <div key={d.id} className="px-4 py-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-white">
                        {d.eventType} · {d.eventId}
                      </span>
                      <span
                        className={`font-mono font-semibold ${
                          d.delivered ? 'text-[#B8F22C]' : 'text-[#F5B73B]'
                        }`}
                      >
                        {d.httpStatus ? `HTTP ${d.httpStatus}` : 'Registrado'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-[#A0A4AD] truncate">
                      X-TroPass-Signature: {d.signatureHeader}
                    </p>
                    <p className="text-[11px] text-[#7E838F] truncate">{d.responseExcerpt}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: DECOUPLED NO ME LAVO PARTNER BRIDGE */}
      {tab === 'nomelavo' && (
        <div className="space-y-6">
          <div className="rounded-2xl bg-[#24272D] border border-white/[0.06] p-5 space-y-2">
            <p className="text-xs font-semibold text-[#B8F22C]">
              Arquitectura desacoplada · Cero acceso compartido a bases de datos
            </p>
            <p className="text-xs text-[#A0A4AD] leading-relaxed">
              No Me Lavo se integra exclusivamente mediante claves API dedicadas (
              <span className="font-mono text-white">tp_nml_...</span>), identificadores
              externos opacos y webhooks firmados. Los endpoints de aliado exponen únicamente
              elegibilidad de movilidad consentida sin exponer datos personales ni tablas internas.
            </p>
          </div>

          <form
            onSubmit={handleCreateNoMeLavoLink}
            className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
          >
            <div className="md:col-span-3">
              <label htmlFor="nml-cust" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                Ref. Cliente No Me Lavo
              </label>
              <input
                id="nml-cust"
                type="text"
                required
                value={nmlCustomerRef}
                onChange={(e) => setNmlCustomerRef(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono text-xs"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="nml-veh" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                Ref. Vehículo externa
              </label>
              <input
                id="nml-veh"
                type="text"
                value={nmlVehicleRef}
                onChange={(e) => setNmlVehicleRef(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono text-xs"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="nml-plate" className="block text-xs font-semibold text-[#E2E4E9] mb-1.5">
                Placa TroPass
              </label>
              <input
                id="nml-plate"
                type="text"
                required
                maxLength={6}
                value={nmlPlate}
                onChange={(e) => setNmlPlate(e.target.value.toUpperCase())}
                className="w-full min-h-[44px] px-3.5 rounded-xl tropass-input font-mono text-sm uppercase"
              />
            </div>
            <div className="md:col-span-3">
              <button
                type="submit"
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] cursor-pointer transition-colors"
              >
                Vincular vía API
              </button>
            </div>
          </form>

          {/* Active links & partner projection */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 space-y-3">
              <h3 className="text-xs font-semibold text-white">
                Vínculos activos ({partnerLinks.filter((l) => l.status === 'ACTIVE').length})
              </h3>
              {partnerLinks.length === 0 ? (
                <p className="text-xs text-[#A0A4AD]">
                  Crea un vínculo opaco para habilitar el intercambio de eventos con No Me Lavo.
                </p>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {partnerLinks.map((link) => (
                    <div key={link.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-mono font-semibold text-white">
                          {link.plate} ↔ {link.externalCustomerRef}
                        </p>
                        <p className="text-[11px] text-[#8E939E]">
                          {link.status === 'ACTIVE' ? 'Activo' : 'Revocado'} ·{' '}
                          {link.consentScopes.join(', ')}
                        </p>
                      </div>
                      {link.status === 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeLink(link.id)}
                          className="text-xs font-semibold text-[#FCA5A5] hover:underline cursor-pointer"
                        >
                          Revocar
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-[#141619] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-white">
                  Proyección de aliado (sin PII)
                </h3>
                <span className="font-mono text-[11px] text-[#B8F22C]">
                  GET /partners/no-me-lavo/mobility-summary
                </span>
              </div>
              <pre className="text-[11px] font-mono text-[#E2E4E9] bg-[#1A1C20] border border-white/[0.06] rounded-xl p-3 overflow-x-auto max-h-44">
                {JSON.stringify(mobilitySummary, null, 2)}
              </pre>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="text-xs text-[#A0A4AD] inline-flex items-center gap-2">
                  Crédito beneficio (COP):
                  <input
                    type="number"
                    min={0}
                    max={200000}
                    step={1000}
                    value={nmlBenefitCop}
                    onChange={(e) => setNmlBenefitCop(Number(e.target.value) || 0)}
                    className="w-24 px-2.5 py-1.5 rounded-lg tropass-input font-mono text-xs"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleSimulateNoMeLavoEvent()}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[#B8F22C] text-[#111214] text-xs font-bold hover:bg-[#C6FA43] cursor-pointer transition-colors"
                >
                  Enviar evento wash.completed
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="space-y-3">
          <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-[#141619] max-h-80 overflow-y-auto">
            {auditList.length === 0 ? (
              <p className="p-5 text-xs text-[#A0A4AD]">
                Los eventos de autenticación, cobros, claves API y webhooks aparecerán aquí.
              </p>
            ) : (
              auditList.map((log) => (
                <div
                  key={log.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-mono font-semibold text-white">
                      {log.action}{' '}
                      <span className="font-normal text-[#8E939E]">
                        · {log.httpMethod} {log.path}
                      </span>
                    </p>
                    <p className="text-[11px] text-[#A0A4AD] truncate">
                      {log.actorLabel} ({log.actorType}) · recurso: {log.resourceType}
                      {log.resourceId ? `#${log.resourceId}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                    <span
                      className={
                        log.statusCode < 400 ? 'text-[#B8F22C] font-semibold' : 'text-[#FCA5A5] font-semibold'
                      }
                    >
                      HTTP {log.statusCode}
                    </span>
                    <span className="text-[#7E838F]">
                      {new Date(log.createdAt).toLocaleString('es-CO', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
