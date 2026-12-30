import crypto from 'node:crypto';
import type {
  OnePayChannel,
  OnePayEnvironmentMode,
  OnePayGatewayStatus,
} from '../../shared/walletTypes';
import { validateAuthorizedGatewayUrl } from '../iprev/validators';

const DEFAULT_ONEPAY_API_BASE = 'https://api.onepay.la/v1';

export interface OnePayCreatePaymentInput {
  amountCop: number;
  title: string;
  reference: string;
  idempotencyKey: string;
  method: OnePayChannel;
  email?: string;
  phone?: string;
}

export interface OnePayCreatePaymentOutput {
  onePayPaymentId: string;
  checkoutUrl: string | null;
  status: 'PENDING' | 'APPROVED';
  idempotentReplay: boolean;
  rawProviderMode: OnePayEnvironmentMode;
}

export class OnePayGatewayClient {
  private readonly baseUrl: URL;
  private readonly secretKey: string;
  private readonly webhookSecret: string;
  private readonly mode: OnePayEnvironmentMode;

  constructor() {
    const rawBase = (process.env.ONEPAY_API_BASE_URL || DEFAULT_ONEPAY_API_BASE).trim();
    this.baseUrl = validateAuthorizedGatewayUrl(rawBase);
    this.secretKey = (process.env.ONEPAY_SECRET_KEY || '').trim();
    this.webhookSecret = (process.env.ONEPAY_WEBHOOK_SECRET || '').trim();

    if (this.secretKey.startsWith('sk_live_')) {
      this.mode = 'ONEPAY_LIVE_API';
    } else if (this.secretKey.startsWith('sk_test_')) {
      this.mode = 'ONEPAY_TEST_API';
    } else {
      this.mode = 'SANDBOX_SIMULATOR';
    }
  }

  getMode(): OnePayEnvironmentMode {
    return this.mode;
  }

  getStatus(): OnePayGatewayStatus {
    return {
      mode: this.mode,
      apiBaseUrl: this.baseUrl.toString().replace(/\/$/, ''),
      secretKeyConfigured: Boolean(this.secretKey),
      webhookSecretConfigured: Boolean(this.webhookSecret),
      supportedMethods: ['PSE', 'NEQUI', 'DAVIPLATA', 'CARD', 'BREB'],
      capabilities: {
        nativeIdempotencyHeader: 'x-idempotency',
        pciDssLevel1Elements: true,
        signedWebhooks: true,
        whatsappAndEmailLinks: true,
        recurringTokenizationReady: true,
      },
      note:
        this.mode === 'SANDBOX_SIMULATOR'
          ? 'Adaptador OnePay Colombia v1 preparado. Configura ONEPAY_SECRET_KEY (sk_test_ o sk_live_) y ONEPAY_WEBHOOK_SECRET en secretos del servidor para procesar contra api.onepay.la/v1.'
          : this.mode === 'ONEPAY_TEST_API'
            ? 'Conectado a OnePay Colombia en ambiente de pruebas (sk_test_).'
            : 'Conectado a OnePay Colombia en ambiente productivo (sk_live_).',
    };
  }

  buildAllowsMap(method: OnePayChannel): {
    cards: boolean;
    pse: boolean;
    wallets: boolean;
    breb: boolean;
  } {
    return {
      cards: method === 'CARD',
      pse: method === 'PSE',
      wallets: method === 'NEQUI' || method === 'DAVIPLATA',
      breb: method === 'BREB',
    };
  }

  /**
   * Crea una intención de pago según la especificación oficial de OnePay Colombia:
   * POST https://api.onepay.la/v1/payments con encabezado x-idempotency.
   */
  async createPayment(input: OnePayCreatePaymentInput): Promise<OnePayCreatePaymentOutput> {
    if (this.mode === 'SANDBOX_SIMULATOR') {
      const simId = `op_sbx_${crypto.randomBytes(6).toString('hex')}`;
      return {
        onePayPaymentId: simId,
        checkoutUrl: null,
        status: 'PENDING',
        idempotentReplay: false,
        rawProviderMode: 'SANDBOX_SIMULATOR',
      };
    }

    const endpoint = new URL('payments', `${this.baseUrl.toString().replace(/\/$/, '')}/`);
    if (endpoint.origin !== this.baseUrl.origin) {
      throw new Error('Ruta de destino OnePay fuera del origen autorizado.');
    }

    const expiration = new Date(Date.now() + 30 * 60 * 1000)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19);

    const payload: Record<string, unknown> = {
      amount: input.amountCop,
      currency: 'COP',
      title: input.title,
      reference: input.reference,
      expiration_date: expiration,
      allows: this.buildAllowsMap(input.method),
    };

    if (input.email) payload.email = input.email;
    if (input.phone) payload.phone = input.phone;

    const response = await fetch(endpoint.toString(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
        'x-idempotency': input.idempotencyKey,
      },
      body: JSON.stringify(payload),
    });

    const replayed = response.headers.get('x-idempotency-replayed') === 'true';
    const data = (await response.json().catch(() => ({}))) as {
      id?: string;
      payment_link?: string;
      checkout_url?: string;
      url?: string;
      status?: string;
      message?: string;
    };

    if (!response.ok) {
      throw new Error(
        data.message || `OnePay rechazó la creación del pago (HTTP ${response.status}).`
      );
    }

    const rawCheckout = data.payment_link || data.checkout_url || data.url || null;
    let safeCheckoutUrl: string | null = null;
    if (rawCheckout && typeof rawCheckout === 'string') {
      try {
        const parsed = validateAuthorizedGatewayUrl(rawCheckout);
        safeCheckoutUrl = parsed.toString();
      } catch {
        safeCheckoutUrl = null;
      }
    }

    return {
      onePayPaymentId: data.id || `op_${crypto.randomBytes(6).toString('hex')}`,
      checkoutUrl: safeCheckoutUrl,
      status: data.status?.toUpperCase() === 'APPROVED' ? 'APPROVED' : 'PENDING',
      idempotentReplay: replayed,
      rawProviderMode: this.mode,
    };
  }

  /**
   * Verifica la firma HMAC-SHA256 de webhooks oficiales de OnePay en tiempo constante.
   */
  verifyWebhookSignature(rawBody: Buffer | string, signatureHeader: string | undefined): boolean {
    if (!this.webhookSecret || !signatureHeader) {
      return false;
    }

    const normalizedSig = signatureHeader
      .trim()
      .replace(/^sha256=/i, '')
      .toLowerCase();

    if (!/^[a-f0-9]{64}$/.test(normalizedSig)) {
      return false;
    }

    const expectedHex = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(rawBody)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(normalizedSig, 'hex');

    if (expectedBuf.length !== providedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  }
}

export const onePayGatewayClient = new OnePayGatewayClient();
