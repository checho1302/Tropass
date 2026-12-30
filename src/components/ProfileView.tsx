import React, { useEffect, useState } from 'react';
import { Bell, LogOut, Save, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useTroPass } from '../context/TroPassContext';
import { troPassEventBus, type TroPassWebhookEvent } from '../services/api/contracts';
import { troPassApi } from '../services/api/tropassClient';
import type { DocumentType } from '../types/tropass';
import { ApiPlatformConsole } from './ApiPlatformConsole';
import { IpRevSandboxConsole } from './IpRevSandboxConsole';

const COLOMBIAN_CITIES = [
  'Bogotá D.C.',
  'Medellín',
  'Cali',
  'Barranquilla',
  'Cartagena',
  'Bucaramanga',
  'Pereira',
  'Manizales',
  'Santa Marta',
  'Ibagué',
  'Villavicencio',
  'Cúcuta',
];

interface ProfileViewProps {
  onShowToast: (msg: string) => void;
  onOpenAdmin?: () => void;
}

export function ProfileView({ onShowToast, onOpenAdmin }: ProfileViewProps) {
  const { user, profile, logout } = useTroPass();

  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [documentType, setDocumentType] = useState<DocumentType>(profile?.documentType || 'CC');
  const [documentNumber, setDocumentNumber] = useState(profile?.documentNumber || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [city, setCity] = useState(profile?.city || 'Bogotá D.C.');
  const [savingProfile, setSavingProfile] = useState(false);

  const [notifyTolls, setNotifyTolls] = useState(profile?.notifyTollPayments ?? true);
  const [notifyLow, setNotifyLow] = useState(profile?.notifyLowBalance ?? true);
  const [notifyPromo, setNotifyPromo] = useState(profile?.notifyPromotions ?? false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [recentEvents, setRecentEvents] = useState<TroPassWebhookEvent[]>(() =>
    troPassEventBus.getRecentEvents()
  );

  useEffect(() => {
    if (profile) {
      setFullName(profile.fullName);
      setDocumentType(profile.documentType);
      setDocumentNumber(profile.documentNumber);
      setPhone(profile.phone);
      setCity(profile.city || 'Bogotá D.C.');
      setNotifyTolls(profile.notifyTollPayments);
      setNotifyLow(profile.notifyLowBalance);
      setNotifyPromo(profile.notifyPromotions);
    }
  }, [profile]);

  useEffect(() => {
    return troPassEventBus.subscribe(() => {
      setRecentEvents([...troPassEventBus.getRecentEvents()]);
    });
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    try {
      await troPassApi.updateUserProfile(user.uid, {
        fullName,
        documentType,
        documentNumber,
        phone,
        city,
      });
      onShowToast('Datos de perfil actualizados correctamente.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingPrefs(true);
    try {
      await troPassApi.updateNotificationPreferences(user.uid, {
        notifyTollPayments: notifyTolls,
        notifyLowBalance: notifyLow,
        notifyPromotions: notifyPromo,
      });
      onShowToast('Preferencias de notificaciones guardadas.');
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="space-y-9 animate-tropass-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-[#8E939E]">
            Titular verificado · Preferencias e integración API
          </p>
          <h1 className="font-display text-3xl sm:text-[34px] font-bold text-white leading-tight mt-1">
            Perfil de Usuario
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1A1C20] border border-white/[0.08] text-[13px] font-semibold text-white hover:bg-[#24272D] transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[#B8F22C]" />
              Panel Administrativo
            </button>
          )}
          <button
            type="button"
            onClick={logout}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1A1C20] border border-white/[0.08] text-[13px] font-semibold text-white hover:bg-[#2A181A] hover:text-[#FCA5A5] hover:border-[#F05252]/35 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Cerrar sesión
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Personal Info Form */}
        <section className="lg:col-span-7 rounded-[28px] surface-card p-6 sm:p-8">
          <div className="flex items-center gap-3.5 pb-5 border-b border-white/[0.07]">
            <div className="w-11 h-11 rounded-2xl bg-[#B8F22C] text-[#111214] flex items-center justify-center shrink-0">
              <UserIcon className="w-5 h-5 stroke-[2.1]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-white truncate">
                {profile?.fullName || user?.displayName || 'Conductor TroPass'}
              </h2>
              <p className="text-xs text-[#8E939E] truncate">
                {profile?.email || user?.email} · Cuenta verificada
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="mt-6 space-y-4">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                Nombre completo
              </label>
              <input
                id="prof-name"
                type="text"
                required
                maxLength={100}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full min-h-[46px] px-4 rounded-xl tropass-input text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="prof-doctype" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                  Documento
                </label>
                <select
                  id="prof-doctype"
                  value={documentType}
                  onChange={(e) => setDocumentType(e.target.value as DocumentType)}
                  className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input text-sm"
                >
                  <option value="CC">C.C.</option>
                  <option value="CE">C.E.</option>
                  <option value="NIT">NIT</option>
                  <option value="PAS">Pasaporte</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="prof-docnum" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                  Número de identificación
                </label>
                <input
                  id="prof-docnum"
                  type="text"
                  maxLength={25}
                  value={documentNumber}
                  onChange={(e) => setDocumentNumber(e.target.value.replace(/[^a-zA-Z0-9-]/g, ''))}
                  placeholder="1020456789"
                  className="w-full min-h-[46px] px-4 rounded-xl tropass-input font-mono text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="prof-phone" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                  Teléfono celular
                </label>
                <input
                  id="prof-phone"
                  type="tel"
                  maxLength={20}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+57 300 123 4567"
                  className="w-full min-h-[46px] px-4 rounded-xl tropass-input font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="prof-city" className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                  Ciudad principal
                </label>
                <select
                  id="prof-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full min-h-[46px] px-3.5 rounded-xl tropass-input text-sm"
                >
                  {COLOMBIAN_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="min-h-[48px] px-6 py-3 rounded-xl bg-[#B8F22C] text-[#111214] text-sm font-bold hover:bg-[#C6FA43] disabled:opacity-60 inline-flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {savingProfile ? 'Guardando...' : 'Guardar perfil'}
              </button>
            </div>
          </form>
        </section>

        {/* Notification Preferences */}
        <section className="lg:col-span-5 rounded-[28px] surface-card p-6 sm:p-7">
          <div className="flex items-center gap-2.5 mb-5">
            <Bell className="w-5 h-5 text-[#B8F22C]" />
            <h2 className="font-display text-lg font-bold text-white">Alertas y notificaciones</h2>
          </div>

          <form onSubmit={handleSavePrefs} className="space-y-4">
            <label className="flex items-start justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-white">Comprobantes de peaje</p>
                <p className="text-xs text-[#8E939E] mt-0.5">
                  Aviso instantáneo por cada débito RFID o QR registrado.
                </p>
              </div>
              <input
                type="checkbox"
                checked={notifyTolls}
                onChange={(e) => setNotifyTolls(e.target.checked)}
                className="mt-1 h-5 w-5 accent-[#B8F22C] cursor-pointer shrink-0"
              />
            </label>

            <div className="border-t border-white/[0.07] pt-4">
              <label className="flex items-start justify-between gap-4 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-white">Alertas de saldo bajo</p>
                  <p className="text-xs text-[#8E939E] mt-0.5">
                    Notificar cuando tu saldo baje del umbral configurado.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={notifyLow}
                  onChange={(e) => setNotifyLow(e.target.checked)}
                  className="mt-1 h-5 w-5 accent-[#B8F22C] cursor-pointer shrink-0"
                />
              </label>
            </div>

            <div className="border-t border-white/[0.07] pt-4">
              <label className="flex items-start justify-between gap-4 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-white">Servicios de movilidad</p>
                  <p className="text-xs text-[#8E939E] mt-0.5">
                    Novedades de parqueaderos, combustibles y convenios viales.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={notifyPromo}
                  onChange={(e) => setNotifyPromo(e.target.checked)}
                  className="mt-1 h-5 w-5 accent-[#B8F22C] cursor-pointer shrink-0"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={savingPrefs}
              className="w-full min-h-[46px] mt-2 rounded-xl bg-[#24272D] hover:bg-[#2C3038] border border-white/[0.08] text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {savingPrefs ? 'Actualizando...' : 'Guardar preferencias'}
            </button>
          </form>
        </section>
      </div>

      {/* Independent TroPass REST API v1, JWT, API Keys, Webhooks, Audit & No Me Lavo Bridge */}
      <ApiPlatformConsole onShowToast={onShowToast} />

      {/* Live Backend IP/REV Interoperability Engine & Independent Sandbox Console */}
      <IpRevSandboxConsole onShowToast={onShowToast} />

      {/* Session Webhooks & Verified Owner UID Footer */}
      <section className="rounded-[24px] surface-card p-6 sm:p-7 space-y-4">
        {recentEvents.length > 0 && (
          <div className="pb-4 border-b border-white/[0.07]">
            <p className="text-xs font-semibold text-white mb-2.5">
              Eventos emitidos al bus interno en esta sesión ({recentEvents.length})
            </p>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {recentEvents.slice(0, 5).map((ev) => (
                <div
                  key={ev.eventId}
                  className="flex items-center justify-between gap-3 text-xs font-mono text-[#A0A4AD] bg-[#24272D] px-3 py-2 rounded-lg"
                >
                  <span className="font-semibold text-[#B8F22C]">{ev.eventType}</span>
                  <span className="truncate">{ev.eventId}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 text-xs text-[#8E939E]">
          <ShieldCheck className="w-4 h-4 text-[#B8F22C] shrink-0" />
          <span>
            Identificador de titular (UID):{' '}
            <span className="font-mono text-white">{user?.uid}</span>
          </span>
        </div>
      </section>
    </div>
  );
}
