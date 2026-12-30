import { auth } from '../../lib/firebase';
import type {
  IpRevAccountModality,
  IpRevBalanceQueryRequest,
  IpRevBalanceQueryResponse,
  IpRevChargeValidationRequest,
  IpRevChargeValidationResult,
  IpRevControlListSnapshot,
  IpRevControlListState,
  IpRevDiscrepancyCase,
  IpRevDiscrepancyType,
  IpRevIdentificationChannel,
  IpRevPassageTransaction,
  IpRevReconciliationReport,
  IpRevReconciliationRunRequest,
  IpRevRefundRecord,
  IpRevSandboxStateSnapshot,
  IpRevTagRecord,
  IpRevVehicleBinding,
  IpRevVehicleCategory,
} from '../../../shared/iprevTypes';

export class IpRevApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = 'IPREV_ERROR') {
    super(message);
    this.name = 'IpRevApiError';
    this.status = status;
    this.code = code;
  }
}

async function callIpRevApi<T>(path: string, init?: RequestInit): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new IpRevApiError('Debes iniciar sesión para operar el motor IP/REV.', 401, 'AUTH_REQUIRED');
  }

  const idToken = await currentUser.getIdToken();
  const response = await fetch(`/api/iprev${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      ...(init?.headers ?? {}),
    },
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const msg =
      (payload && typeof payload.message === 'string' && payload.message) ||
      `Error ${response.status} en el motor backend IP/REV.`;
    const code = (payload && typeof payload.error === 'string' && payload.error) || 'IPREV_HTTP_ERROR';
    throw new IpRevApiError(msg, response.status, code);
  }

  return payload as T;
}

export const ipRevBackendClient = {
  getSandboxState(): Promise<IpRevSandboxStateSnapshot> {
    return callIpRevApi<IpRevSandboxStateSnapshot>('/sandbox/state', { method: 'GET' });
  },

  resetSandbox(): Promise<IpRevSandboxStateSnapshot> {
    return callIpRevApi<IpRevSandboxStateSnapshot>('/sandbox/reset', { method: 'POST' });
  },

  topUpSandbox(amountCop: number): Promise<{ balanceCop: number }> {
    return callIpRevApi<{ balanceCop: number }>('/sandbox/topup', {
      method: 'POST',
      body: JSON.stringify({ amountCop }),
    });
  },

  // 1. Registro y vinculación vehicular
  bindVehicle(payload: {
    plate: string;
    category: IpRevVehicleCategory;
    credentialCode?: string;
    modality?: IpRevAccountModality;
    alprReady?: boolean;
  }): Promise<{ binding: IpRevVehicleBinding }> {
    return callIpRevApi<{ binding: IpRevVehicleBinding }>('/vehicles/bind', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateVehicleStatus(
    plate: string,
    serviceStatus: 'ACTIVE' | 'SUSPENDED'
  ): Promise<{ binding: IpRevVehicleBinding }> {
    return callIpRevApi<{ binding: IpRevVehicleBinding }>(
      `/vehicles/${encodeURIComponent(plate)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ serviceStatus }),
      }
    );
  },

  // 2. Gestión de TAG autorizados (ISO/IEC 18000-63 + Listas de Control)
  registerTag(payload: {
    plate: string;
    tidHex: string;
    epcHex: string;
    providerLabel?: string;
    initialListState?: IpRevControlListState;
  }): Promise<{ tag: IpRevTagRecord }> {
    return callIpRevApi<{ tag: IpRevTagRecord }>('/tags/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTagStatus(
    tagId: string,
    listState: IpRevControlListState
  ): Promise<{ tag: IpRevTagRecord }> {
    return callIpRevApi<{ tag: IpRevTagRecord }>(
      `/tags/${encodeURIComponent(tagId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ listState }),
      }
    );
  },

  getControlList(): Promise<IpRevControlListSnapshot> {
    return callIpRevApi<IpRevControlListSnapshot>('/lists/control', { method: 'GET' });
  },

  // 3. Consulta de saldos
  queryBalance(payload: IpRevBalanceQueryRequest): Promise<IpRevBalanceQueryResponse> {
    return callIpRevApi<IpRevBalanceQueryResponse>('/balances/query', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 4. Validación previa de cobros
  validateCharge(payload: IpRevChargeValidationRequest): Promise<IpRevChargeValidationResult> {
    return callIpRevApi<IpRevChargeValidationResult>('/charges/validate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 5. Recepción de transacciones de paso (OP -> INT)
  ingestTransaction(payload: {
    operatorCode?: string;
    stationCode: string;
    laneId?: string;
    operatorPassageId?: string;
    plate: string;
    tidHex?: string;
    epcHex?: string;
    detectedCategory: IpRevVehicleCategory;
    chargedAmountCop: number;
    passageTimestampIso?: string;
    channel?: IpRevIdentificationChannel;
  }): Promise<{
    transaction: IpRevPassageTransaction;
    validation: IpRevChargeValidationResult;
    idempotentReplay: boolean;
  }> {
    return callIpRevApi('/transactions/ingest', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 6. Conciliación financiera (OP vs INT)
  runReconciliation(
    payload: IpRevReconciliationRunRequest
  ): Promise<{ report: IpRevReconciliationReport }> {
    return callIpRevApi<{ report: IpRevReconciliationReport }>('/reconciliation/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // 7. Devoluciones y resolución de discrepancias (OBIP / PQRS)
  openDiscrepancy(payload: {
    transactionId: string;
    type: IpRevDiscrepancyType;
    claimedAmountCop?: number;
    description?: string;
  }): Promise<{ discrepancy: IpRevDiscrepancyCase }> {
    return callIpRevApi<{ discrepancy: IpRevDiscrepancyCase }>('/discrepancies', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  resolveDiscrepancy(
    discrepancyId: string,
    payload: {
      decision: 'APPROVE_REFUND' | 'REJECT';
      approvedRefundCop?: number;
      resolutionNotes?: string;
    }
  ): Promise<{
    discrepancy: IpRevDiscrepancyCase;
    refund: IpRevRefundRecord | null;
    newBalanceCop: number;
  }> {
    return callIpRevApi(`/discrepancies/${encodeURIComponent(discrepancyId)}/resolve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
