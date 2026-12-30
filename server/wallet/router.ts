import { Router, type Request, type Response } from 'express';
import { requireFirebaseAuth, type AuthenticatedRequest } from '../iprev/authMiddleware';
import { walletLedgerEngine } from './ledgerEngine';
import { onePayGatewayClient } from './onepayAdapter';

export const walletRouter = Router();

function sendWalletError(res: Response, err: unknown, fallbackStatus = 400): void {
  const message = err instanceof Error ? err.message : 'Operación inválida en la billetera TroPass.';
  res.status(fallbackStatus).json({
    error: 'WALLET_DOMAIN_ERROR',
    message,
  });
}

/**
 * Webhook oficial de OnePay Colombia:
 * Utiliza el rawBody exacto recibido en red para verificación HMAC-SHA256 en tiempo constante.
 */
walletRouter.post('/onepay/webhook', (req: Request, res: Response) => {
  const signature =
    req.header('x-onepay-signature') ||
    req.header('x-signature') ||
    req.header('onepay-signature');

  const rawBody =
    (req as Request & { rawBody?: Buffer }).rawBody ??
    Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));

  const validSig = onePayGatewayClient.verifyWebhookSignature(rawBody, signature);
  if (!validSig) {
    res.status(401).json({
      error: 'INVALID_WEBHOOK_SIGNATURE',
      message: 'Firma HMAC-SHA256 de OnePay inválida o secreto de webhook no configurado.',
    });
    return;
  }

  try {
    const parsed = (
      typeof req.body === 'object' && req.body !== null
        ? req.body
        : JSON.parse(rawBody.toString('utf-8'))
    ) as {
      id?: unknown;
      event?: unknown;
      data?: { id?: unknown; reference?: unknown; status?: unknown };
    };
    const outcome = walletLedgerEngine.handleVerifiedWebhookEvent(parsed);
    res.status(200).json({ ok: true, ...outcome });
  } catch (err) {
    sendWalletError(res, err, 400);
  }
});

// Todas las demás rutas de billetera y libro contable requieren sesión verificada Firebase Auth
walletRouter.use(requireFirebaseAuth);

walletRouter.get('/state', (req: AuthenticatedRequest, res: Response) => {
  const uid = req.authUser!.uid;
  res.json(walletLedgerEngine.getSnapshot(uid));
});

walletRouter.post('/sync-history', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const result = walletLedgerEngine.syncExistingTransactions(uid, req.body?.transactions || []);
    res.json(result);
  } catch (err) {
    sendWalletError(res, err);
  }
});

walletRouter.post('/onepay/payments', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const idempotencyHeader = req.header('x-idempotency');
    const result = await walletLedgerEngine.createOnePayPaymentIntent(uid, {
      ...(req.body || {}),
      idempotencyKey: idempotencyHeader || req.body?.idempotencyKey,
      email: req.authUser?.email,
    });
    if (result.idempotentReplay) {
      res.setHeader('x-idempotency-replayed', 'true');
    }
    res.status(result.idempotentReplay ? 200 : 201).json(result);
  } catch (err) {
    sendWalletError(res, err);
  }
});

walletRouter.post('/onepay/payments/:intentId/confirm', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const result = walletLedgerEngine.confirmSandboxIntent(uid, String(req.params.intentId));
    res.json(result);
  } catch (err) {
    sendWalletError(res, err);
  }
});

walletRouter.post('/ledger/record-toll', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const idempotencyHeader = req.header('x-idempotency');
    const result = walletLedgerEngine.recordTollDebit(uid, {
      ...(req.body || {}),
      idempotencyKey: idempotencyHeader || req.body?.idempotencyKey,
    });
    if (result.idempotentReplay) {
      res.setHeader('x-idempotency-replayed', 'true');
    }
    res.status(result.idempotentReplay ? 200 : 201).json(result);
  } catch (err) {
    sendWalletError(res, err);
  }
});

walletRouter.post('/reconciliation/run', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const report = walletLedgerEngine.runOnePayReconciliation(uid, req.body || {});
    res.status(201).json({ report });
  } catch (err) {
    sendWalletError(res, err);
  }
});

walletRouter.get('/receipts/:receiptId', (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.authUser!.uid;
    const receipt = walletLedgerEngine.getReceipt(uid, String(req.params.receiptId));
    res.json({ receipt });
  } catch (err) {
    sendWalletError(res, err, 404);
  }
});
