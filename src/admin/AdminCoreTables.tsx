import React, { useState } from 'react';
import { RotateCcw, Search } from 'lucide-react';
import {
  adminApiClient,
  type AdminTransactionRow,
  type AdminUserRow,
  type AdminVehicleRow,
} from '../services/api/adminClient';
import { formatCOP } from '../types/tropass';

const ROLE_OPTIONS = [
  { value: 'user', label: 'Conductor (usuario)' },
  { value: 'fleet_manager', label: 'Gestor de Flota' },
  { value: 'support_agent', label: 'Agente de Soporte' },
  { value: 'auditor', label: 'Auditor (solo lectura)' },
  { value: 'finance_admin', label: 'Admin Financiero' },
  { value: 'operations_admin', label: 'Admin Operaciones' },
  { value: 'super_admin', label: 'Super Administrador' },
];

const TAG_STATUS_OPTIONS = [
  { value: 'NOT_REQUESTED', label: 'Sin TAG físico' },
  { value: 'REQUESTED', label: 'Solicitado' },
  { value: 'PENDING_PROVIDER_CONFIRMATION', label: 'Pend. confirmación' },
  { value: 'LINKED', label: 'TAG Vinculado' },
  { value: 'SUSPENDED', label: 'TAG Suspendido' },
] as const;

// ============================================================================
// USERS & ROLE ASSIGNMENT MODULE
// ============================================================================
export function AdminUsersSection({
  users,
  canManageRoles,
  onReload,
  onToast,
  onError,
}: {
  users: AdminUserRow[];
  canManageRoles: boolean;
  onReload: (q?: string, role?: string) => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [busyId, setBusyId] = useState<number | null>(null);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    void onReload(search, roleFilter);
  };

  const handleChangeRole = async (userId: number, nextRole: string) => {
    setBusyId(userId);
    try {
      await adminApiClient.updateUserRole(userId, nextRole);
      onToast('Rol administrativo actualizado y registrado en auditoría.');
      await onReload(search, roleFilter);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo actualizar el rol.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#1D1D1F]">Gestión de Usuarios</h1>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            Titulares registrados, saldos de billetera, flota asociada y asignación de roles.
          </p>
        </div>

        <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#86868B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar correo, nombre o ciudad..."
              className="min-h-[38px] pl-8 pr-3 rounded-xl bg-white border border-black/[0.1] text-xs w-56 focus:outline-none focus:border-[#0A7A58]"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              void onReload(search, e.target.value);
            }}
            className="min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.1] text-xs"
          >
            <option value="ALL">Todos los roles</option>
            {ROLE_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="min-h-[38px] px-3.5 rounded-xl bg-[#1D1D1F] text-white text-xs font-semibold cursor-pointer"
          >
            Filtrar
          </button>
        </form>
      </div>

      <div className="rounded-2xl bg-white border border-black/[0.07] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-black/[0.06] bg-[#FAFAFB] text-[#6E6E73] text-left">
                <th className="py-3 px-4 font-semibold">Titular / Correo</th>
                <th className="py-3 px-3 font-semibold">Ciudad</th>
                <th className="py-3 px-3 font-semibold text-right">Vehículos</th>
                <th className="py-3 px-3 font-semibold text-right">Saldo Billetera</th>
                <th className="py-3 px-4 font-semibold">Rol y Permisos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#6E6E73]">
                    No se encontraron usuarios con ese criterio.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-[#F5F5F7]/60">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#1D1D1F]">{u.fullName || 'Titular TroPass'}</p>
                      <p className="text-[11px] font-mono text-[#6E6E73]">{u.email}</p>
                    </td>
                    <td className="py-3 px-3 text-[#6E6E73]">{u.city || 'Bogotá'}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#1D1D1F]">
                      {u.vehicleCount}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#1D1D1F]">
                      {formatCOP(u.walletBalanceCop)}
                    </td>
                    <td className="py-3 px-4">
                      {canManageRoles ? (
                        <select
                          aria-label={`Rol de ${u.email}`}
                          disabled={busyId === u.id}
                          value={u.role}
                          onChange={(e) => void handleChangeRole(u.id, e.target.value)}
                          className="min-h-[34px] px-2.5 rounded-lg border border-black/[0.12] bg-white text-xs font-medium text-[#1D1D1F]"
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-mono text-[11px] font-semibold text-[#0A7A58]">
                          {ROLE_OPTIONS.find((r) => r.value === u.role)?.label || u.role}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// VEHICLES & TAG RFID MANAGEMENT MODULE
// ============================================================================
export function AdminVehiclesTagsSection({
  vehicles,
  canEditVehicles,
  canManageTags,
  onReload,
  onToast,
  onError,
}: {
  vehicles: AdminVehicleRow[];
  canEditVehicles: boolean;
  canManageTags: boolean;
  onReload: (q?: string) => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [tagDrafts, setTagDrafts] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const handleVehicleStatus = async (
    vehicleId: number,
    status: 'ACTIVE' | 'SUSPENDED' | 'RETIRED'
  ) => {
    setBusyId(vehicleId);
    try {
      await adminApiClient.updateVehicleStatus(vehicleId, status);
      onToast('Estado del vehículo actualizado.');
      await onReload(search);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error actualizando vehículo.');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateTag = async (
    credId: number,
    payload: Parameters<typeof adminApiClient.updateTag>[1]
  ) => {
    setBusyId(credId);
    try {
      await adminApiClient.updateTag(credId, payload);
      onToast('Estado de credencial y TAG RFID actualizado en PostgreSQL.');
      await onReload(search);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error actualizando TAG.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#1D1D1F]">Vehículos y TAG RFID</h1>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            Control de placas registradas, credenciales virtuales TroPass, validación de TAG físicos y
            reconocimiento ALPR.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onReload(search);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Placa, credencial, TAG o correo..."
            className="min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.1] text-xs w-60"
          />
          <button
            type="submit"
            className="min-h-[38px] px-3.5 rounded-xl bg-[#1D1D1F] text-white text-xs font-semibold cursor-pointer"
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
                <th className="py-3 px-4 font-semibold">Vehículo / Titular</th>
                <th className="py-3 px-3 font-semibold">Credencial</th>
                <th className="py-3 px-3 font-semibold">Estado Vehículo</th>
                <th className="py-3 px-3 font-semibold">Serial TAG Físico</th>
                <th className="py-3 px-4 font-semibold">Estado Proveedor TAG</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {vehicles.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#6E6E73]">
                    No hay vehículos registrados en la base operativa todavía.
                  </td>
                </tr>
              ) : (
                vehicles.map((v) => {
                  const cred = v.credential;
                  const draftVal =
                    cred && tagDrafts[cred.id] !== undefined
                      ? tagDrafts[cred.id]
                      : cred?.tagReference || '';
                  return (
                    <tr key={v.id} className="hover:bg-[#F5F5F7]/60">
                      <td className="py-3 px-4">
                        <p className="font-mono font-bold text-[#1D1D1F]">
                          {v.plate}{' '}
                          <span className="font-sans font-normal text-[#6E6E73]">
                            · {v.brand} {v.model} (Cat. {v.category})
                          </span>
                        </p>
                        <p className="text-[11px] text-[#6E6E73]">{v.ownerEmail}</p>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-[#1D1D1F]">
                        {cred ? (
                          <div>
                            <p className="font-semibold">{cred.credentialCode}</p>
                            <p className="text-[#6E6E73]">
                              {cred.status} · ALPR {cred.alprOptIn ? 'Activo' : 'Inactivo'}
                            </p>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {canEditVehicles ? (
                          <select
                            disabled={busyId === v.id}
                            value={v.status}
                            onChange={(e) =>
                              void handleVehicleStatus(
                                v.id,
                                e.target.value as 'ACTIVE' | 'SUSPENDED' | 'RETIRED'
                              )
                            }
                            className="min-h-[32px] px-2 rounded-lg border border-black/[0.12] bg-white text-xs"
                          >
                            <option value="ACTIVE">Activo</option>
                            <option value="SUSPENDED">Suspendido</option>
                            <option value="RETIRED">Retirado</option>
                          </select>
                        ) : (
                          <span className="font-semibold text-[#1D1D1F]">{v.status}</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {cred && canManageTags ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={draftVal}
                              onChange={(e) =>
                                setTagDrafts((prev) => ({
                                  ...prev,
                                  [cred.id]: e.target.value.toUpperCase(),
                                }))
                              }
                              placeholder="TAG-COL-..."
                              className="min-h-[32px] w-32 px-2 rounded-lg border border-black/[0.12] font-mono text-[11px]"
                            />
                            <button
                              type="button"
                              disabled={busyId === cred.id}
                              onClick={() =>
                                void handleUpdateTag(cred.id, {
                                  tagReference: draftVal || null,
                                })
                              }
                              className="min-h-[32px] px-2.5 rounded-lg bg-[#F5F5F7] hover:bg-[#ECECEF] text-[11px] font-semibold text-[#1D1D1F] cursor-pointer"
                            >
                              Guardar
                            </button>
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] text-[#6E6E73]">
                            {cred?.tagReference || 'Sin asignar'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {cred && canManageTags ? (
                          <select
                            disabled={busyId === cred.id}
                            value={cred.tagProviderStatus}
                            onChange={(e) =>
                              void handleUpdateTag(cred.id, {
                                tagProviderStatus: e.target.value as
                                  | 'NOT_REQUESTED'
                                  | 'REQUESTED'
                                  | 'PENDING_PROVIDER_CONFIRMATION'
                                  | 'LINKED'
                                  | 'SUSPENDED',
                              })
                            }
                            className="min-h-[32px] px-2 rounded-lg border border-black/[0.12] bg-white text-xs"
                          >
                            {TAG_STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-[#6E6E73]">{cred?.tagProviderStatus || '—'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// TRANSACTIONS & CONTROLLED REFUNDS MODULE
// ============================================================================
export function AdminTransactionsSection({
  transactions,
  canRefund,
  onReload,
  onToast,
  onError,
}: {
  transactions: AdminTransactionRow[];
  canRefund: boolean;
  onReload: (q?: string, type?: string) => Promise<void>;
  onToast: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [busyId, setBusyId] = useState<number | null>(null);

  const handleRefund = async (txId: number) => {
    setBusyId(txId);
    try {
      await adminApiClient.refundTransaction(txId);
      onToast('Reembolso acreditado al usuario y registrado en auditoría.');
      await onReload(search, typeFilter);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo procesar el reembolso.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#1D1D1F]">Transacciones</h1>
          <p className="text-xs text-[#6E6E73] mt-0.5">
            Libro de movimientos de peajes, recargas, beneficios de aliados y devoluciones.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onReload(search, typeFilter);
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Referencia, correo o descripción..."
            className="min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.1] text-xs w-56"
          />
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              void onReload(search, e.target.value);
            }}
            className="min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.1] text-xs"
          >
            <option value="ALL">Todos los tipos</option>
            <option value="TOLL_CHARGE">Cobro Peaje</option>
            <option value="RECHARGE">Recarga</option>
            <option value="REFUND">Reembolso</option>
            <option value="PARTNER_BENEFIT">Beneficio Aliado</option>
          </select>
          <button
            type="submit"
            className="min-h-[38px] px-3.5 rounded-xl bg-[#1D1D1F] text-white text-xs font-semibold cursor-pointer"
          >
            Filtrar
          </button>
        </form>
      </div>

      <div className="rounded-2xl bg-white border border-black/[0.07] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-black/[0.06] bg-[#FAFAFB] text-[#6E6E73] text-left">
                <th className="py-3 px-4 font-semibold">Referencia / Fecha</th>
                <th className="py-3 px-3 font-semibold">Usuario / Placa</th>
                <th className="py-3 px-3 font-semibold">Detalle</th>
                <th className="py-3 px-3 font-semibold text-right">Monto COP</th>
                <th className="py-3 px-3 font-semibold">Estado</th>
                <th className="py-3 px-4 font-semibold text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#6E6E73]">
                    No hay transacciones registradas con este filtro.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#F5F5F7]/60">
                    <td className="py-3 px-4 font-mono">
                      <p className="font-semibold text-[#1D1D1F]">{tx.referenceCode}</p>
                      <p className="text-[11px] text-[#86868B]">
                        {new Date(tx.createdAt).toLocaleString('es-CO', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </p>
                    </td>
                    <td className="py-3 px-3">
                      <p className="text-[#1D1D1F]">{tx.userEmail}</p>
                      {tx.plate && (
                        <p className="font-mono text-[11px] text-[#6E6E73]">Placa {tx.plate}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-[#6E6E73]">
                      <p className="text-[#1D1D1F] font-medium">{tx.description}</p>
                      <p className="font-mono text-[11px]">
                        {tx.type} · {tx.channel}
                      </p>
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums font-semibold ${
                        tx.direction === 'CREDIT' ? 'text-[#0A7A58]' : 'text-[#1D1D1F]'
                      }`}
                    >
                      {tx.direction === 'CREDIT' ? '+' : '-'}
                      {formatCOP(tx.amountCop)}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] font-semibold text-[#6E6E73]">
                      {tx.status}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {canRefund && tx.direction === 'DEBIT' && tx.status !== 'REVERSED' ? (
                        <button
                          type="button"
                          disabled={busyId === tx.id}
                          onClick={() => void handleRefund(tx.id)}
                          className="min-h-[32px] px-2.5 rounded-lg border border-black/[0.12] hover:bg-[#F5F5F7] text-[11px] font-semibold text-[#1D1D1F] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reembolsar
                        </button>
                      ) : (
                        <span className="text-[#86868B]">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
