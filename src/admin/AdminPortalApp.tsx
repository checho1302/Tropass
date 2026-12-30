import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  BarChart3,
  Building2,
  Car,
  FileSpreadsheet,
  Headphones,
  LogOut,
  Menu,
  RefreshCw,
  Scale,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useTroPass } from '../context/TroPassContext';
import {
  adminApiClient,
  type AdminAnalyticsResponse,
  type AdminAuditLogRow,
  type AdminFinancialRecordRow,
  type AdminGranularity,
  type AdminProviderRow,
  type AdminReconciliationRow,
  type AdminSessionResponse,
  type AdminSupportTicketRow,
  type AdminTransactionRow,
  type AdminUserRow,
  type AdminVehicleRow,
} from '../services/api/adminClient';
import {
  AdminTransactionsSection,
  AdminUsersSection,
  AdminVehiclesTagsSection,
} from './AdminCoreTables';
import {
  AdminAuditRolesSection,
  AdminFinanceSection,
  AdminProvidersSection,
  AdminReconciliationsSection,
  AdminSupportSection,
} from './AdminFinanceOps';
import { AdminOverviewSection } from './AdminOverviewSection';

type AdminSection =
  | 'overview'
  | 'users'
  | 'vehicles'
  | 'transactions'
  | 'finance'
  | 'reconciliations'
  | 'providers'
  | 'support'
  | 'audit';

const ADMIN_NAV: {
  id: AdminSection;
  label: string;
  requiredPerm: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: 'Resumen Ejecutivo', requiredPerm: 'admin:analytics:read', icon: BarChart3 },
  { id: 'users', label: 'Usuarios y Roles', requiredPerm: 'admin:users:read', icon: Users },
  { id: 'vehicles', label: 'Vehículos y TAG', requiredPerm: 'admin:vehicles:read', icon: Car },
  {
    id: 'transactions',
    label: 'Transacciones',
    requiredPerm: 'admin:transactions:read',
    icon: ArrowLeftRight,
  },
  {
    id: 'finance',
    label: 'Ingresos y Costos',
    requiredPerm: 'admin:finance:read',
    icon: FileSpreadsheet,
  },
  {
    id: 'reconciliations',
    label: 'Conciliaciones',
    requiredPerm: 'admin:reconciliations:read',
    icon: Scale,
  },
  { id: 'providers', label: 'Proveedores', requiredPerm: 'admin:providers:read', icon: Building2 },
  { id: 'support', label: 'Soporte', requiredPerm: 'admin:support:read', icon: Headphones },
  { id: 'audit', label: 'Roles y Auditoría', requiredPerm: 'admin:audit:read', icon: ShieldCheck },
];

interface AdminPortalAppProps {
  onExitAdmin: () => void;
}

export function AdminPortalApp({ onExitAdmin }: AdminPortalAppProps) {
  const { logout } = useTroPass();

  const [session, setSession] = useState<AdminSessionResponse | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [accessDeniedMessage, setAccessDeniedMessage] = useState<string | null>(null);

  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [granularity, setGranularity] = useState<AdminGranularity>('monthly');

  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Module datasets
  const [analytics, setAnalytics] = useState<AdminAnalyticsResponse | null>(null);
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [vehiclesList, setVehiclesList] = useState<AdminVehicleRow[]>([]);
  const [transactionsList, setTransactionsList] = useState<AdminTransactionRow[]>([]);
  const [financeList, setFinanceList] = useState<AdminFinancialRecordRow[]>([]);
  const [reconciliationsList, setReconciliationsList] = useState<AdminReconciliationRow[]>([]);
  const [providersList, setProvidersList] = useState<AdminProviderRow[]>([]);
  const [ticketsList, setTicketsList] = useState<AdminSupportTicketRow[]>([]);
  const [auditList, setAuditList] = useState<AdminAuditLogRow[]>([]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const loadSession = useCallback(async () => {
    setSessionLoading(true);
    setAccessDeniedMessage(null);
    try {
      const me = await adminApiClient.getMe();
      setSession(me);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No tienes permisos para acceder al panel administrativo.';
      setAccessDeniedMessage(msg);
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const hasPerm = useCallback(
    (perm: string) => Boolean(session?.admin.permissions.includes(perm)),
    [session]
  );

  const loadAnalytics = useCallback(async (g: AdminGranularity) => {
    const data = await adminApiClient.getAnalytics(g);
    setAnalytics(data);
  }, []);

  const loadUsers = useCallback(async (q = '', role = 'ALL') => {
    const res = await adminApiClient.getUsers(q, role);
    setUsersList(res.users);
  }, []);

  const loadVehicles = useCallback(async (q = '') => {
    const res = await adminApiClient.getVehicles(q);
    setVehiclesList(res.vehicles);
  }, []);

  const loadTransactions = useCallback(async (q = '', type = 'ALL') => {
    const res = await adminApiClient.getTransactions(q, type);
    setTransactionsList(res.transactions);
  }, []);

  const loadFinance = useCallback(async () => {
    const [finRes, provRes] = await Promise.all([
      adminApiClient.getFinance(),
      adminApiClient.getProviders().catch(() => ({ providers: [] })),
    ]);
    setFinanceList(finRes.records);
    setProvidersList(provRes.providers);
  }, []);

  const loadReconciliations = useCallback(async () => {
    const [reconRes, provRes] = await Promise.all([
      adminApiClient.getReconciliations(),
      adminApiClient.getProviders().catch(() => ({ providers: [] })),
    ]);
    setReconciliationsList(reconRes.reconciliations);
    setProvidersList(provRes.providers);
  }, []);

  const loadProviders = useCallback(async () => {
    const res = await adminApiClient.getProviders();
    setProvidersList(res.providers);
  }, []);

  const loadSupport = useCallback(async (status = 'ALL') => {
    const res = await adminApiClient.getSupportTickets(status);
    setTicketsList(res.tickets);
  }, []);

  const loadAudit = useCallback(async (q = '') => {
    const res = await adminApiClient.getAuditLogs(q);
    setAuditList(res.auditLogs);
  }, []);

  const loadActiveSection = useCallback(
    async (sec: AdminSection, g: AdminGranularity) => {
      if (!session) return;
      setLoading(true);
      setErrorBanner(null);
      try {
        if (sec === 'overview') await loadAnalytics(g);
        else if (sec === 'users') await loadUsers();
        else if (sec === 'vehicles') await loadVehicles();
        else if (sec === 'transactions') await loadTransactions();
        else if (sec === 'finance') await loadFinance();
        else if (sec === 'reconciliations') await loadReconciliations();
        else if (sec === 'providers') await loadProviders();
        else if (sec === 'support') await loadSupport();
        else if (sec === 'audit') await loadAudit();
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Error cargando el módulo.');
      } finally {
        setLoading(false);
      }
    },
    [
      session,
      loadAnalytics,
      loadUsers,
      loadVehicles,
      loadTransactions,
      loadFinance,
      loadReconciliations,
      loadProviders,
      loadSupport,
      loadAudit,
    ]
  );

  useEffect(() => {
    if (session) {
      void loadActiveSection(section, granularity);
    }
  }, [session, section, granularity, loadActiveSection]);

  if (sessionLoading) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] flex flex-col items-center justify-center p-6">
        <p className="font-display text-lg font-bold text-[#1D1D1F]">TroPass Admin</p>
        <p className="text-xs text-[#6E6E73] mt-2">Verificando rol y permisos administrativos...</p>
      </div>
    );
  }

  if (accessDeniedMessage || !session) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-white border border-black/[0.08] p-7 space-y-4">
          <div className="w-11 h-11 rounded-2xl bg-[#1D1D1F] text-emerald-400 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h1 className="font-display text-xl font-bold text-[#1D1D1F]">
            Acceso administrativo restringido
          </h1>
          <p className="text-sm text-[#6E6E73]">
            {accessDeniedMessage || 'Tu cuenta actual no tiene permisos para este panel.'}
          </p>
          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onExitAdmin}
              className="min-h-[42px] px-4 rounded-xl bg-[#1D1D1F] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver a TroPass App
            </button>
          </div>
        </div>
      </div>
    );
  }

  const visibleNav = ADMIN_NAV.filter((item) => hasPerm(item.requiredPerm));
  const activeNavMeta = visibleNav.find((n) => n.id === section) ?? visibleNav[0];

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-black/[0.07] z-30">
        <div className="px-5 py-5 border-b border-black/[0.06] flex items-center justify-between">
          <div>
            <p className="font-display text-base font-bold tracking-tight text-[#1D1D1F]">
              TroPass <span className="text-[#0A7A58]">Admin</span>
            </p>
            <p className="text-[11px] text-[#6E6E73]">Portal Administrativo Web</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto" aria-label="Navegación administrativa">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-[13px] font-semibold flex items-center gap-2.5 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#1D1D1F] text-white'
                    : 'text-[#6E6E73] hover:bg-[#F5F5F7] hover:text-[#1D1D1F]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-400' : ''}`} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-black/[0.06] space-y-3">
          <div className="rounded-xl bg-[#F5F5F7] p-3">
            <p className="text-[11px] font-semibold text-[#0A7A58]">{session.admin.roleLabel}</p>
            <p className="text-xs font-semibold text-[#1D1D1F] truncate mt-0.5">
              {session.admin.email}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExitAdmin}
              className="flex-1 min-h-[38px] px-3 rounded-xl border border-black/[0.1] bg-white hover:bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              App Conductor
            </button>
            <button
              type="button"
              onClick={logout}
              aria-label="Cerrar sesión"
              className="min-h-[38px] min-w-[38px] rounded-xl border border-black/[0.1] bg-white hover:bg-red-50 hover:text-red-700 flex items-center justify-center cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/35 flex">
          <div className="w-72 bg-white h-full p-4 flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-black/[0.06]">
              <p className="font-display text-base font-bold">
                TroPass <span className="text-[#0A7A58]">Admin</span>
              </p>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 rounded-lg text-[#6E6E73]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 py-3 space-y-1 overflow-y-auto">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold flex items-center gap-2.5 ${
                      active ? 'bg-[#1D1D1F] text-white' : 'text-[#6E6E73]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={onExitAdmin}
              className="min-h-[40px] rounded-xl border border-black/[0.1] text-xs font-semibold text-[#1D1D1F] inline-flex items-center justify-center gap-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver a TroPass App
            </button>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Sticky Top Breadcrumb Bar */}
        <header className="sticky top-0 z-20 h-14 bg-white/90 backdrop-blur-xl border-b border-black/[0.07] px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir menú administrativo"
              className="lg:hidden p-2 rounded-xl hover:bg-black/[0.05] text-[#1D1D1F]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-[#6E6E73] truncate">
              <span className="font-semibold text-[#1D1D1F]">TroPass Admin</span>
              <span>/</span>
              <span className="font-medium text-[#0A7A58] truncate">
                {activeNavMeta?.label || 'Resumen Ejecutivo'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadActiveSection(section, granularity)}
              disabled={loading}
              className="min-h-[36px] px-3 rounded-xl bg-[#F5F5F7] hover:bg-[#ECECEF] text-xs font-semibold text-[#1D1D1F] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
            <button
              type="button"
              onClick={onExitAdmin}
              className="hidden sm:inline-flex min-h-[36px] px-3 rounded-xl border border-black/[0.1] bg-white hover:bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F] items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              App Conductor
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-8 py-7 space-y-5">
          {errorBanner && (
            <div
              role="alert"
              className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800 flex items-center justify-between gap-3"
            >
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="text-red-700 font-semibold cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          )}

          {section === 'overview' && (
            <AdminOverviewSection
              analytics={analytics}
              granularity={granularity}
              loading={loading}
              onChangeGranularity={setGranularity}
            />
          )}

          {section === 'users' && (
            <AdminUsersSection
              users={usersList}
              canManageRoles={hasPerm('admin:roles:manage')}
              onReload={loadUsers}
              onToast={showToast}
              onError={setErrorBanner}
            />
          )}

          {section === 'vehicles' && (
            <AdminVehiclesTagsSection
              vehicles={vehiclesList}
              canEditVehicles={hasPerm('admin:vehicles:write')}
              canManageTags={hasPerm('admin:tags:manage')}
              onReload={loadVehicles}
              onToast={showToast}
              onError={setErrorBanner}
            />
          )}

          {section === 'transactions' && (
            <AdminTransactionsSection
              transactions={transactionsList}
              canRefund={hasPerm('admin:transactions:refund')}
              onReload={loadTransactions}
              onToast={showToast}
              onError={setErrorBanner}
            />
          )}

          {section === 'finance' && (
            <AdminFinanceSection
              records={financeList}
              providers={providersList}
              canWrite={hasPerm('admin:finance:write')}
              onReload={loadFinance}
              onToast={showToast}
              onError={setErrorBanner}
            />
          )}

          {section === 'reconciliations' && (
            <AdminReconciliationsSection
              reconciliations={reconciliationsList}
              providers={providersList}
              canWrite={hasPerm('admin:reconciliations:write')}
              onReload={loadReconciliations}
              onToast={showToast}
              onError={setErrorBanner}
            />
          )}

          {section === 'providers' && (
            <AdminProvidersSection
              providers={providersList}
              canWrite={hasPerm('admin:providers:write')}
              onReload={loadProviders}
              onToast={showToast}
              onError={setErrorBanner}
            />
          )}

          {section === 'support' && (
            <AdminSupportSection
              tickets={ticketsList}
              canWrite={hasPerm('admin:support:write')}
              onReload={loadSupport}
              onToast={showToast}
              onError={setErrorBanner}
            />
          )}

          {section === 'audit' && (
            <AdminAuditRolesSection
              roleMatrix={session.roleMatrix}
              auditLogs={auditList}
              onReloadAudit={loadAudit}
            />
          )}
        </main>
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 bg-[#1D1D1F] text-white px-5 py-3 rounded-2xl shadow-xl text-xs font-medium flex items-center gap-3"
        >
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-emerald-400 font-semibold cursor-pointer"
          >
            OK
          </button>
        </div>
      )}
    </div>
  );
}
