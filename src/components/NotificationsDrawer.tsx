import React from 'react';
import { Bell, Car, CheckCheck, CreditCard, MapPin, Radio, Trash2, X } from 'lucide-react';
import { useTroPass } from '../context/TroPassContext';
import { troPassApi } from '../services/api/tropassClient';
import { formatDateCO, type NotificationCategory } from '../types/tropass';

interface NotificationsDrawerProps {
  open: boolean;
  onClose: () => void;
}

function CategoryIcon({ category }: { category: NotificationCategory }) {
  switch (category) {
    case 'TOLL':
      return <MapPin className="w-4 h-4 text-[#B8F22C]" />;
    case 'WALLET':
      return <CreditCard className="w-4 h-4 text-[#B8F22C]" />;
    case 'RFID':
      return <Radio className="w-4 h-4 text-white" />;
    case 'VEHICLE':
      return <Car className="w-4 h-4 text-white" />;
    default:
      return <Bell className="w-4 h-4 text-[#A0A4AD]" />;
  }
}

export function NotificationsDrawer({ open, onClose }: NotificationsDrawerProps) {
  const { user, notifications, unreadCount } = useTroPass();

  if (!open) return null;

  const handleMarkRead = async (id: string, isRead: boolean) => {
    if (!user || isRead) return;
    await troPassApi.markNotificationRead(user.uid, id);
  };

  const handleMarkAll = async () => {
    if (!user) return;
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    await troPassApi.markAllNotificationsRead(user.uid, unreadIds);
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    await troPassApi.deleteNotification(user.uid, id);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex justify-end animate-tropass-fade"
      role="dialog"
      aria-modal="true"
      aria-label="Centro de notificaciones"
    >
      <div className="w-full max-w-md bg-[#16181C] border-l border-white/[0.08] text-white h-full flex flex-col shadow-2xl animate-tropass-sheet">
        <div className="px-6 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Notificaciones</h2>
            <p className="text-xs text-[#8E939E]">
              {unreadCount > 0 ? `${unreadCount} sin leer` : 'Todas al día'}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAll}
                className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-[#B8F22C] hover:bg-[#B8F22C]/12 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <CheckCheck className="w-4 h-4" />
                Marcar todo
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar notificaciones"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#A0A4AD] hover:bg-white/[0.07] hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
          {notifications.length === 0 ? (
            <div className="p-10 text-center">
              <Bell className="w-8 h-8 text-[#565B65] mx-auto mb-3" />
              <p className="text-sm font-medium text-white">Sin notificaciones</p>
              <p className="text-xs text-[#8E939E] mt-1">
                Aquí recibirás alertas de pagos de peaje, recargas y estado de tu TAG.
              </p>
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                onClick={() => handleMarkRead(n.id, n.read)}
                className={`p-5 transition-colors cursor-pointer ${
                  n.read
                    ? 'bg-transparent hover:bg-[#1E2126]'
                    : 'bg-[#B8F22C]/[0.06] hover:bg-[#B8F22C]/[0.1]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#24272D] border border-white/[0.07] flex items-center justify-center shrink-0 mt-0.5">
                      <CategoryIcon category={n.category} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white leading-snug">{n.title}</p>
                      <p className="text-xs text-[#A0A4AD] mt-1 leading-relaxed">{n.message}</p>
                      <p className="text-[11px] text-[#707580] mt-2">
                        {formatDateCO(n.createdAt)} · {n.read ? 'Leída' : 'Nueva'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDelete(n.id);
                    }}
                    aria-label="Eliminar notificación"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#707580] hover:bg-[#2A181A] hover:text-[#FCA5A5] shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
