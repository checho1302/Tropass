import { Router, type Response } from 'express';
import { IPREV_NORMATIVE_REFERENCES } from '../../shared/iprevTypes';
import { requireFirebaseAuth, type AuthenticatedRequest } from './authMiddleware';
import { ipRevEngine } from './engine';

export const ipRevRouter = Router();

// Todas las rutas del motor IP/REV exigen sesión verificada de Firebase Auth
ipRevRouter.use(requireFirebaseAuth);

function sendDomainError(res: Response, err: unknown, fallbackStatus = 400): void {
  const message = err instanceof Error ? err.message : 'Solicitud inválida en el motor IP/REV.';
  res.status(fallbackStatus).json({
    error: 'IPREV_DOMAIN_ERROR',
    message,
  });
}

// Especificación normativa y estado de adaptador (sin exponer secretos)
ipRevRouter.get('/spec', (_req: AuthenticatedRequest, res: Response) => {
  res.json({
    gateway: ipRevEngine.getGatewayStatus(),
    normativeReferences: IPREV_NORMATIVE_REFERENCES,
    stations: ipRevEngine.getStations(),
  });
});

// Estado completo del entorno de pruebas independiente del titular autenticado
ipRevRouter.get('/sandbox/state', (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  res.json(ipRevEngine.getSnapshot(uid));
});

ipRevRouter.post('/sandbox/reset', (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  res.json(ipRevEngine.resetWorkspace(uid));
});

ipRevRouter.post('/sandbox/topup', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const result = ipRevEngine.topUpSandboxBalance(uid, req.body?.amountCop);
    res.json(result);
  } catch (err) {
    sendDomainError(res, err);
  }
});

// 1. Registro y vinculación vehicular
ipRevRouter.post('/vehicles/bind', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const binding = ipRevEngine.bindVehicle(uid, req.body || {});
    res.status(201).json({ binding });
  } catch (err) {
    sendDomainError(res, err);
  }
});

ipRevRouter.patch('/vehicles/:plate/status', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const status = req.body?.serviceStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    const binding = ipRevEngine.updateVehicleServiceStatus(uid, req.params.plate, status);
    res.json({ binding });
  } catch (err) {
    sendDomainError(res, err);
  }
});

// 2. Gestión de TAG autorizados (ISO/IEC 18000-63 + Listas de Control)
ipRevRouter.post('/tags/register', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const tag = ipRevEngine.registerTag(uid, req.body || {});
    res.status(201).json({ tag });
  } catch (err) {
    sendDomainError(res, err);
  }
});

ipRevRouter.patch('/tags/:tagId/status', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const tag = ipRevEngine.updateTagListState(uid, String(req.params.tagId), req.body?.listState);
    res.json({ tag });
  } catch (err) {
    sendDomainError(res, err);
  }
});

ipRevRouter.get('/lists/control', (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  res.json(ipRevEngine.getControlListSnapshot(uid));
});

// 3. Consulta de saldos y elegibilidad
ipRevRouter.post('/balances/query', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const result = ipRevEngine.queryBalance(uid, req.body || {});
    res.json(result);
  } catch (err) {
    sendDomainError(res, err);
  }
});

// 4. Validación previa de cobros (Art. 27, categoría, anti-duplicidad, TAG, saldo)
ipRevRouter.post('/charges/validate', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const result = ipRevEngine.validateCharge(uid, req.body || {});
    res.json(result);
  } catch (err) {
    sendDomainError(res, err);
  }
});

// 5. Recepción de transacciones de paso (OP -> INT)
ipRevRouter.post('/transactions/ingest', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const result = ipRevEngine.ingestPassageTransaction(uid, req.body || {});
    res.status(result.idempotentReplay ? 200 : 201).json(result);
  } catch (err) {
    sendDomainError(res, err);
  }
});

// 6. Conciliación financiera (cruce de archivo OP vs libro INT)
ipRevRouter.post('/reconciliation/run', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const report = ipRevEngine.runFinancialReconciliation(uid, req.body || {});
    res.status(201).json({ report });
  } catch (err) {
    sendDomainError(res, err);
  }
});

// 7. Devoluciones y resolución de discrepancias (OBIP / PQRS)
ipRevRouter.post('/discrepancies', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const discrepancy = ipRevEngine.openDiscrepancy(uid, req.body || {});
    res.status(201).json({ discrepancy });
  } catch (err) {
    sendDomainError(res, err);
  }
});

ipRevRouter.post('/discrepancies/:discrepancyId/resolve', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const result = ipRevEngine.resolveDiscrepancy(
      uid,
      String(req.params.discrepancyId),
      req.body || {}
    );
    res.json(result);
  } catch (err) {
    sendDomainError(res, err);
  }
});
