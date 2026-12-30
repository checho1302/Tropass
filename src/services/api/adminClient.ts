import { auth } from '../../lib/firebase';

export type AdminGranularity = 'daily' | 'monthly' | 'annual';

export interface AdminRoleDef {
  role: string;
  label: string;
  description: string;
  permissions: string[];
}

export interface AdminSessionResponse {
  admin: {
    userId: number;
    uid: string;
    email: string;
    fullName: string;
    role: string;
    roleLabel: string;
    permissions: string[];
  };
  roleMatrix: AdminRoleDef[];
}

export interface AdminAnalyticsResponse {
  granularity: AdminGranularity;
  kpis: {
    activeUsers: number;
    registeredUsers: number;
    activeVehicles: number;
    linkedTags: number;
    transactedVolumeCop: number;
    ownRevenueCop: number;
    commissionsCop: number;
    totalCostsCop: number;
    netProfitCop: number;
    profitMarginPct: number;
    takeRatePct: number;
    totalTransactions: number;
    pendingReconciliations: number;
    openSupportTickets: number;
  };
  series: {
    periodKey: string;
    label: string;
    activeUsers: number;
    volumeCop: number;
    revenueCop: number;
    costsCop: number;
    profitCop: number;
    marginPct: number;
    txCount: number;
  }[];
  revenueBreakdown: { category: string; amountCop: number }[];
  costBreakdown: { category: string; amountCop: number }[];
}

export interface AdminUserRow {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: string;
  city: string;
  phone: string;
  walletBalanceCop: number;
  autoPayEnabled: boolean;
  vehicleCount: number;
  createdAt: string;
}

export interface AdminVehicleRow {
  id: number;
  plate: string;
  brand: string;
  model: string;
  year: number;
  category: string;
  status: string;
  ownerEmail: string;
  ownerName: string;
  credential: {
    id: number;
    credentialCode: string;
    status: string;
    tagReference: string | null;
    tagProviderStatus: string;
    alprOptIn: boolean;
  } | null;
}

export interface AdminTransactionRow {
  id: number;
  type: string;
  direction: string;
  amountCop: number;
  balanceAfterCop: number;
  description: string;
  referenceCode: string;
  channel: string;
  status: string;
  userEmail: string;
  plate: string;
  createdAt: string;
}

export interface AdminFinancialRecordRow {
  id: number;
  entryDate: string;
  category: string;
  direction: 'REVENUE' | 'COST';
  providerId: number | null;
  providerName: string;
  grossVolumeCop: number;
  amountCop: number;
  description: string;
  referenceCode: string;
}

export interface AdminReconciliationRow {
  id: number;
  batchCode: string;
  providerId: number;
  providerName: string;
  providerCode: string;
  commissionRateBps: number;
  periodStart: string;
  periodEnd: string;
  expectedVolumeCop: number;
  reportedVolumeCop: number;
  discrepancyCop: number;
  commissionCop: number;
  netSettlementCop: number;
  transactionCount: number;
  status: 'PENDING' | 'MATCHED' | 'DISCREPANCY' | 'SETTLED';
  notes: string;
  settledAt: string | null;
  createdAt: string;
}

export interface AdminProviderRow {
  id: number;
  code: string;
  name: string;
  category: 'TOLL_OPERATOR' | 'TAG_SUPPLIER' | 'PAYMENT_GATEWAY' | 'PARTNER_MOBILITY';
  nit: string;
  contactEmail: string;
  commissionRateBps: number;
  settlementCycleDays: number;
  monthlyFixedCostCop: number;
  status: 'ACTIVE' | 'PAUSED' | 'ONBOARDING';
}

export interface AdminSupportTicketRow {
  id: number;
  ticketCode: string;
  userEmail: string;
  plate: string;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'OPEN' | 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED';
  subject: string;
  description: string;
  assignedToEmail: string;
  resolutionNotes: string;
  createdAt: string;
}

export interface AdminAuditLogRow {
  id: number;
  actorUid: string;
  actorType: string;
  actorLabel: string;
  action: string;
  resourceType: string;
  resourceId: string;
  httpMethod: string;
  path: string;
  statusCode: number;
  ipAddress: string;
  createdAt: string;
}

async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Debes iniciar sesión para acceder al panel administrativo.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`/api/admin${path}`, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    message?: string;
  };
  if (!res.ok) {
    const err = new Error(data.message || data.error || `Error HTTP ${res.status}`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.error;
    throw err;
  }
  return data;
}

export const adminApiClient = {
  getMe() {
    return adminFetch<AdminSessionResponse>('/me');
  },
  getAnalytics(granularity: AdminGranularity) {
    return adminFetch<AdminAnalyticsResponse>(`/analytics?granularity=${granularity}`);
  },
  getUsers(q = '', role = 'ALL') {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (role && role !== 'ALL') params.set('role', role);
    return adminFetch<{ users: AdminUserRow[] }>(`/users?${params.toString()}`);
  },
  updateUserRole(id: number, role: string) {
    return adminFetch<{ user: AdminUserRow }>(`/users/${id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },
  getVehicles(q = '') {
    const params = q ? `?q=${encodeURIComponent(q)}` : '';
    return adminFetch<{ vehicles: AdminVehicleRow[] }>(`/vehicles${params}`);
  },
  updateVehicleStatus(id: number, status: 'ACTIVE' | 'SUSPENDED' | 'RETIRED') {
    return adminFetch<{ vehicle: AdminVehicleRow }>(`/vehicles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },
  updateTag(
    credentialId: number,
    payload: {
      status?: 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
      tagReference?: string | null;
      tagProviderStatus?:
        | 'NOT_REQUESTED'
        | 'REQUESTED'
        | 'PENDING_PROVIDER_CONFIRMATION'
        | 'LINKED'
        | 'SUSPENDED';
      alprOptIn?: boolean;
    }
  ) {
    return adminFetch<{ credential: NonNullable<AdminVehicleRow['credential']> }>(
      `/tags/${credentialId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },
  getTransactions(q = '', type = 'ALL') {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (type && type !== 'ALL') params.set('type', type);
    return adminFetch<{ transactions: AdminTransactionRow[] }>(`/transactions?${params.toString()}`);
  },
  refundTransaction(id: number) {
    return adminFetch<{ refundTransaction: AdminTransactionRow }>(`/transactions/${id}/refund`, {
      method: 'POST',
    });
  },
  getFinance() {
    return adminFetch<{ records: AdminFinancialRecordRow[] }>('/finance');
  },
  createFinanceRecord(payload: {
    entryDate: string;
    direction: 'REVENUE' | 'COST';
    category: string;
    providerId?: number | null;
    grossVolumeCop: number;
    amountCop: number;
    description: string;
  }) {
    return adminFetch<{ record: AdminFinancialRecordRow }>('/finance', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getReconciliations() {
    return adminFetch<{ reconciliations: AdminReconciliationRow[] }>('/reconciliations');
  },
  createReconciliation(payload: {
    providerId: number;
    periodStart: string;
    periodEnd: string;
    expectedVolumeCop: number;
    reportedVolumeCop: number;
    transactionCount: number;
    notes?: string;
  }) {
    return adminFetch<{ reconciliation: AdminReconciliationRow }>('/reconciliations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateReconciliation(
    id: number,
    payload: { status: 'PENDING' | 'MATCHED' | 'DISCREPANCY' | 'SETTLED'; notes?: string }
  ) {
    return adminFetch<{ reconciliation: AdminReconciliationRow }>(`/reconciliations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  getProviders() {
    return adminFetch<{ providers: AdminProviderRow[] }>('/providers');
  },
  createProvider(payload: {
    code: string;
    name: string;
    category: AdminProviderRow['category'];
    nit: string;
    contactEmail: string;
    commissionRateBps: number;
    settlementCycleDays: number;
    monthlyFixedCostCop: number;
  }) {
    return adminFetch<{ provider: AdminProviderRow }>('/providers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateProvider(
    id: number,
    payload: Partial<
      Pick<
        AdminProviderRow,
        'commissionRateBps' | 'settlementCycleDays' | 'monthlyFixedCostCop' | 'status'
      >
    >
  ) {
    return adminFetch<{ provider: AdminProviderRow }>(`/providers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  getSupportTickets(status = 'ALL') {
    const params = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
    return adminFetch<{ tickets: AdminSupportTicketRow[] }>(`/support${params}`);
  },
  createSupportTicket(payload: {
    userEmail: string;
    plate?: string;
    category: string;
    priority: AdminSupportTicketRow['priority'];
    subject: string;
    description: string;
  }) {
    return adminFetch<{ ticket: AdminSupportTicketRow }>('/support', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateSupportTicket(
    id: number,
    payload: {
      status?: AdminSupportTicketRow['status'];
      priority?: AdminSupportTicketRow['priority'];
      assignedToEmail?: string;
      resolutionNotes?: string;
    }
  ) {
    return adminFetch<{ ticket: AdminSupportTicketRow }>(`/support/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  getAuditLogs(q = '') {
    const params = q ? `?q=${encodeURIComponent(q)}` : '';
    return adminFetch<{ auditLogs: AdminAuditLogRow[]; count: number }>(`/audit-logs${params}`);
  },
};
