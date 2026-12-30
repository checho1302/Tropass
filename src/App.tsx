import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Car, Home, Map as MapIcon, ShieldCheck, User, Wallet } from 'lucide-react';
import { AdminPortalApp } from './admin/AdminPortalApp';
import { AuthScreen } from './components/AuthScreen';
import { DashboardHome, type AppTab } from './components/DashboardHome';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { ProfileView } from './components/ProfileView';
import { TollMapView } from './components/TollMapView';
import { VehiclesView } from './components/VehiclesView';
import { VirtualCredentialModal } from './components/VirtualCredentialModal';
import { WalletView } from './components/WalletView';
import { useTroPass } from './context/TroPassContext';
import { haptics } from './lib/haptics';
import { formatCOP, type Transaction, type Vehicle } from './types/tropass';

const DESKTOP_NAV_ITEMS: {
  id: AppTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'vehicles', label: 'Vehículos', icon: Car },
  { id: 'wallet', label: 'Saldo', icon: Wallet },
  { id: 'map', label: 'Mapa', icon: MapIcon },
  { id: 'profile', label: 'Perfil', icon: User },
];

const MOBILE_DOCK_ITEMS: {
  id: AppTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'vehicles', label: 'Vehículos', icon: Car },
  { id: 'wallet', label: 'Saldo', icon: Wallet },
  { id: 'map', label: 'Mapa', icon: MapIcon },
];

export function TroPassWordmark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <span
      className={`font-display font-bold tracking-[-0.03em] leading-none inline-flex items-baseline whitespace-nowrap select-none ${
        size === 'lg' ? 'text-[26px]' : 'text-[21px]'
      }`}
    >
      <span className="text-white">Tro</span>
      <span className="text-[#B8F22C]">Pass</span>
    </span>
  );
}

export default function App() {
  const { user, authReady, dataLoading, profile, vehicles, getCredentialByVehicleId, unreadCount } =
    useTroPass();

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [notifOpen, setNotifOpen] = useState(false);
  const [credentialVehicleId, setCredentialVehicleId] = useState<string | null>(null);
  const credentialVehicle = credentialVehicleId
    ? vehicles.find((v) => v.id === credentialVehicleId) || null
    : null;
  const handleOpenCredentialModal = useCallback((v: Vehicle) => {
    setCredentialVehicleId(v.id);
  }, []);
  const [openCreateVehicle, setOpenCreateVehicle] = useState(false);
  const [initialRfidVehicle, setInitialRfidVehicle] = useState<Vehicle | null>(null);
  const [focusRecharge, setFocusRecharge] = useState(false);
  const [mapVehicleId, setMapVehicleId] = useState<string | null>(null);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    window.location.pathname.startsWith('/admin')
  );
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(window.location.pathname.startsWith('/admin'));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToAdmin = useCallback(() => {
    haptics.selection();
    window.history.pushState({}, '', '/admin');
    setIsAdminRoute(true);
  }, []);

  const navigateToConsumerApp = useCallback(() => {
    window.history.pushState({}, '', '/');
    setIsAdminRoute(false);
  }, []);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleSelectTab = useCallback((tab: AppTab) => {
    haptics.selection();
    setActiveTab(tab);
  }, []);

  const handleOpenQuickRecharge = useCallback(() => {
    haptics.impact();
    setActiveTab('wallet');
    setFocusRecharge(true);
  }, []);

  const handleOpenRegisterVehicle = useCallback(() => {
    haptics.selection();
    setActiveTab('vehicles');
    setOpenCreateVehicle(true);
  }, []);

  const handleOpenRfid = useCallback((vehicle: Vehicle) => {
    setActiveTab('vehicles');
    setInitialRfidVehicle(vehicle);
  }, []);

  const handleGoToMapFromCredential = useCallback((vehicle: Vehicle) => {
    setMapVehicleId(vehicle.id);
    setActiveTab('map');
  }, []);

  const handleSelectTransactionFromHome = useCallback((tx: Transaction) => {
    setSelectedTx(tx);
    setActiveTab('wallet');
  }, []);

  const quotaBanner = mapsQuotaExceeded ? (
    <div className="bg-[#2B2415] border-b border-[#F5B73B]/30 text-[#FCD98B] px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50">
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-[#B8F22C]"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#111214] flex flex-col items-center justify-center p-6">
        <TroPassWordmark size="lg" />
        <p className="text-xs text-[#8E939E] mt-3">Iniciando sesión segura...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        {quotaBanner}
        <AuthScreen />
      </>
    );
  }

  if (isAdminRoute) {
    return (
      <>
        {quotaBanner}
        <AdminPortalApp onExitAdmin={navigateToConsumerApp} />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#111214] text-white flex flex-col">
      {quotaBanner}

      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Desktop Carbon & Graphite Sidebar Rail */}
        <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#15171A] border-r border-white/[0.06] z-30">
          <div className="px-6 py-6 flex items-center justify-between">
            <button
              type="button"
              onClick={() => handleSelectTab('home')}
              className="whitespace-nowrap cursor-pointer"
              aria-label="TroPass Inicio"
            >
              <TroPassWordmark />
            </button>
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Abrir notificaciones"
              className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full text-[#A0A4AD] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
            >
              <Bell className="w-[19px] h-[19px] stroke-[1.8]" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#B8F22C] text-[#111214] font-mono text-[9px] font-bold flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          </div>

          <nav className="flex-1 px-4 space-y-1.5" aria-label="Navegación principal">
            {DESKTOP_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`w-full min-h-[46px] px-4 py-2.5 rounded-2xl text-[14px] font-semibold flex items-center gap-3 transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#B8F22C] text-[#111214]'
                      : 'text-[#A0A4AD] hover:bg-[#1E2126] hover:text-white'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0 stroke-[2]" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Balance Summary + Independent Admin Portal Launcher */}
          <div className="p-4 border-t border-white/[0.06] space-y-2.5">
            <button
              type="button"
              onClick={handleOpenQuickRecharge}
              className="w-full p-4 rounded-2xl bg-[#1E2126] hover:bg-[#262A30] border border-white/[0.06] transition-colors text-left cursor-pointer"
            >
              <p className="text-[11px] font-medium text-[#8E939E]">Saldo disponible</p>
              <p className="font-mono tabular-nums text-lg font-bold text-white mt-0.5">
                {formatCOP(profile?.walletBalance ?? 0)}
              </p>
              <p className="text-xs font-semibold text-[#B8F22C] mt-1.5">Recargar saldo →</p>
            </button>
            <button
              type="button"
              onClick={navigateToAdmin}
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-white/[0.08] bg-[#1A1C20] hover:bg-[#24272D] text-xs font-semibold text-[#D1D5DB] hover:text-white inline-flex items-center justify-between transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#B8F22C]" />
                Panel Administrativo
              </span>
              <span className="text-[#8E939E]">→</span>
            </button>
          </div>
        </aside>

        {/* Mobile Troppa Header: Profile (Left) · TroPass Wordmark (Center) · Bell (Right) */}
        <header className="lg:hidden sticky top-0 z-30 h-[56px] bg-[#111214]/90 backdrop-blur-xl px-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => handleSelectTab('profile')}
            aria-label="Abrir perfil"
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full transition-colors cursor-pointer ${
              activeTab === 'profile'
                ? 'text-[#B8F22C] bg-[#B8F22C]/12'
                : 'text-white/90 hover:bg-white/[0.06]'
            }`}
          >
            <User className="w-[21px] h-[21px] stroke-[1.8]" />
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab('home')}
            className="whitespace-nowrap shrink-0 cursor-pointer"
            aria-label="TroPass Inicio"
          >
            <TroPassWordmark />
          </button>

          <button
            type="button"
            onClick={() => {
              haptics.selection();
              setNotifOpen(true);
            }}
            aria-label="Abrir notificaciones"
            className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-white/90 hover:bg-white/[0.06] cursor-pointer"
          >
            <Bell className="w-[21px] h-[21px] stroke-[1.8]" />
            {unreadCount > 0 && (
              <span className="absolute top-2 right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-[#B8F22C] text-[#111214] font-mono text-[9px] font-bold flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
        </header>

        {/* Main Content Canvas */}
        <main className="flex-1 lg:pl-64 pb-28 lg:pb-14">
          <div className="max-w-6xl mx-auto px-4 sm:px-7 lg:px-11 pt-3 pb-6 lg:py-10">
            {dataLoading && !profile ? (
              <div className="py-24 text-center">
                <p className="text-sm font-medium text-[#8E939E]">
                  Sincronizando tu cuenta TroPass...
                </p>
              </div>
            ) : (
              <>
                {activeTab === 'home' && (
                  <DashboardHome
                    onNavigate={handleSelectTab}
                    onOpenCredential={handleOpenCredentialModal}
                    onManageRfid={handleOpenRfid}
                    onOpenQuickRecharge={handleOpenQuickRecharge}
                    onOpenRegisterVehicle={handleOpenRegisterVehicle}
                    onSelectTransaction={handleSelectTransactionFromHome}
                  />
                )}
                {activeTab === 'vehicles' && (
                  <VehiclesView
                    openCreateInitially={openCreateVehicle}
                    onCreateHandled={() => setOpenCreateVehicle(false)}
                    initialRfidVehicle={initialRfidVehicle}
                    onRfidHandled={() => setInitialRfidVehicle(null)}
                    onOpenCredential={handleOpenCredentialModal}
                    onShowToast={showToast}
                  />
                )}
                {activeTab === 'wallet' && (
                  <WalletView
                    focusRechargeInitially={focusRecharge}
                    onFocusHandled={() => setFocusRecharge(false)}
                    selectedTransaction={selectedTx}
                    onSelectTransaction={setSelectedTx}
                    onShowToast={showToast}
                  />
                )}
                {activeTab === 'map' && (
                  <TollMapView
                    initialVehicleId={mapVehicleId}
                    onShowToast={showToast}
                    onGoToWallet={handleOpenQuickRecharge}
                    onGoToVehicles={handleOpenRegisterVehicle}
                  />
                )}
                {activeTab === 'profile' && (
                  <ProfileView onShowToast={showToast} onOpenAdmin={navigateToAdmin} />
                )}
              </>
            )}
          </div>
        </main>

        {/* Mobile Floating Graphite Bottom Navigation Bar (Troppa signature pill dock) */}
        <nav
          aria-label="Navegación móvil"
          className="lg:hidden fixed bottom-3 left-4 right-4 z-40 max-w-md mx-auto pb-safe pointer-events-none"
        >
          <div className="pointer-events-auto rounded-full bg-[#22252A]/95 backdrop-blur-xl border border-white/[0.08] shadow-[0_16px_40px_rgba(0,0,0,0.65)] px-2 py-1.5">
            <div className="grid grid-cols-4 items-center h-[54px]">
              {MOBILE_DOCK_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className={`min-h-[46px] rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                      active ? 'text-[#B8F22C]' : 'text-[#8E939E] hover:text-white'
                    }`}
                  >
                    <Icon className="w-[20px] h-[20px] stroke-[1.9]" />
                    <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>
      </div>

      <NotificationsDrawer open={notifOpen} onClose={() => setNotifOpen(false)} />

      {credentialVehicle && (
        <VirtualCredentialModal
          vehicle={credentialVehicle}
          credential={getCredentialByVehicleId(credentialVehicle.id)}
          ownerUid={user.uid}
          ownerName={profile?.fullName || user.displayName || 'Titular TroPass'}
          walletBalance={profile?.walletBalance ?? 0}
          onClose={() => setCredentialVehicleId(null)}
          onOpenRfid={handleOpenRfid}
          onGoToMap={handleGoToMapFromCredential}
          onShowToast={showToast}
        />
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 lg:bottom-6 right-4 left-4 sm:left-auto sm:max-w-md z-50 bg-[#24272D] border border-white/[0.1] text-white px-5 py-3.5 rounded-2xl shadow-2xl text-sm font-medium flex items-center justify-between gap-4 animate-tropass-sheet"
        >
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs text-[#B8F22C] font-bold whitespace-nowrap cursor-pointer"
          >
            OK
          </button>
        </div>
      )}
    </div>
  );
}
