import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AppConfigService } from '../../../core/config/app-config.service.js';

export interface CreatePayPalOrderInput {
  amount: number;
  currency?: string;
  description: string;
  referenceId: string;
  returnUrl: string;
  cancelUrl: string;
}

export interface CreatePayPalOrderResult {
  orderId: string;
  status: string;
  approvalUrl: string;
}

export interface CapturePayPalOrderResult {
  orderId: string;
  captureId: string;
  status: string;
  amount: number;
  currency: string;
}

export interface VerifyPayPalWebhookInput {
  headers: Record<string, string | string[] | undefined>;
  webhookEvent: Record<string, unknown>;
}

interface PayPalOAuthResponse {
  access_token?: string;
  expires_in?: number;
}

interface PayPalLink {
  href: string;
  rel: string;
}

interface PayPalOrderApiResponse {
  id: string;
  status: string;
  links?: PayPalLink[];
  purchase_units?: Array<{
    payments?: {
      captures?: Array<{
        id: string;
        status: string;
        amount?: { value?: string; currency_code?: string };
      }>;
    };
  }>;
}

const PAYPAL_TIMEOUT_MS = 15_000;

@Injectable()
export class PayPalSandboxService {
  private readonly logger = new Logger(PayPalSandboxService.name);
  private cachedAccessToken: string | null = null;
  private tokenExpiresAt = 0;

  constructor(private readonly appConfig: AppConfigService) {}

  get baseUrl(): string {
    return this.appConfig.paypalMode === 'live'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com';
  }

  isConfigured(): boolean {
    return Boolean(
      this.appConfig.paypalClientId && this.appConfig.paypalClientSecret,
    );
  }

  async createOrder(
    input: CreatePayPalOrderInput,
  ): Promise<CreatePayPalOrderResult> {
    const token = await this.getAccessToken();
    const currency = (input.currency?.trim() || 'MXN').toUpperCase();
    const value = Number(input.amount).toFixed(2);

    const payload = {
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: input.referenceId,
          description: input.description.slice(0, 127),
          amount: {
            currency_code: currency,
            value,
          },
        },
      ],
      application_context: {
        brand_name: 'Empleado Digital',
        landing_page: 'LOGIN',
        user_action: 'PAY_NOW',
        return_url: input.returnUrl,
        cancel_url: input.cancelUrl,
      },
    };

    const data = await this.requestJson<PayPalOrderApiResponse>(
      '/v2/checkout/orders',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
    );

    const approvalLink =
      data.links?.find((link) => link.rel === 'approve') ??
      data.links?.find((link) => link.rel === 'payer-action');

    if (!data.id || !approvalLink?.href) {
      throw new BadGatewayException(
        'PayPal Sandbox no devolvio orden o approvalUrl valida',
      );
    }

    return {
      orderId: data.id,
      status: data.status,
      approvalUrl: approvalLink.href,
    };
  }

  async captureOrder(paypalOrderId: string): Promise<CapturePayPalOrderResult> {
    const token = await this.getAccessToken();
    const data = await this.requestJson<PayPalOrderApiResponse>(
      `/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      },
    );

    const capture = data.purchase_units?.[0]?.payments?.captures?.[0];
    if (!capture?.id || data.status !== 'COMPLETED') {
      throw new BadGatewayException(
        `PayPal Sandbox no completo la captura de la orden ${paypalOrderId} (status=${data.status})`,
      );
    }

    return {
      orderId: data.id,
      captureId: capture.id,
      status: capture.status || data.status,
      amount: Number(capture.amount?.value ?? 0),
      currency: capture.amount?.currency_code ?? 'MXN',
    };
  }

  async verifyWebhookSignature(
    input: VerifyPayPalWebhookInput,
  ): Promise<boolean> {
    const webhookId = this.appConfig.paypalWebhookId;
    if (!webhookId || !this.isConfigured()) {
      this.logger.warn(
        'PAYPAL_WEBHOOK_ID o credenciales PayPal faltantes para verificar webhook',
      );
      return false;
    }

    const authAlgo = this.readHeader(input.headers, 'paypal-auth-algo');
    const certUrl = this.readHeader(input.headers, 'paypal-cert-url');
    const transmissionId = this.readHeader(
      input.headers,
      'paypal-transmission-id',
    );
    const transmissionSig = this.readHeader(
      input.headers,
      'paypal-transmission-sig',
    );
    const transmissionTime = this.readHeader(
      input.headers,
      'paypal-transmission-time',
    );

    if (
      !authAlgo ||
      !certUrl ||
      !transmissionId ||
      !transmissionSig ||
      !transmissionTime
    ) {
      return false;
    }

    try {
      const token = await this.getAccessToken();
      const response = await this.requestJson<{ verification_status?: string }>(
        '/v1/notifications/verify-webhook-signature',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            auth_algo: authAlgo,
            cert_url: certUrl,
            transmission_id: transmissionId,
            transmission_sig: transmissionSig,
            transmission_time: transmissionTime,
            webhook_id: webhookId,
            webhook_event: input.webhookEvent,
          }),
        },
      );

      return response.verification_status === 'SUCCESS';
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : 'Error verificando firma';
      this.logger.warn(`Fallo verificacion criptografica PayPal: ${msg}`);
      return false;
    }
  }

  protected async getAccessToken(): Promise<string> {
    if (this.cachedAccessToken && Date.now() < this.tokenExpiresAt) {
      return this.cachedAccessToken;
    }

    const clientId = this.appConfig.paypalClientId;
    const clientSecret = this.appConfig.paypalClientSecret;
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableException(
        'Credenciales de PayPal Sandbox no configuradas en el servidor',
      );
    }

    const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString(
      'base64',
    );

    const data = await this.requestJson<PayPalOAuthResponse>(
      '/v1/oauth2/token',
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${credentials}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
      },
    );

    if (!data.access_token) {
      throw new BadGatewayException(
        'PayPal Sandbox no emitio access_token OAuth2',
      );
    }

    const ttlMs = Math.max(60, (data.expires_in ?? 300) - 60) * 1000;
    this.cachedAccessToken = data.access_token;
    this.tokenExpiresAt = Date.now() + ttlMs;
    return this.cachedAccessToken;
  }

  protected async requestJson<T>(
    path: string,
    init: RequestInit,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PAYPAL_TIMEOUT_MS);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsed: unknown = {};
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = { raw: rawText };
        }
      }

      if (!response.ok) {
        const errObj = parsed as { message?: string; name?: string };
        const detail = errObj?.message || errObj?.name || response.statusText;
        throw new BadGatewayException(
          `PayPal Sandbox rechazo la solicitud (${response.status}): ${detail}`,
        );
      }

      return parsed as T;
    } catch (error: unknown) {
      if (error instanceof BadGatewayException || error instanceof ServiceUnavailableException) {
        throw error;
      }
      const msg =
        error instanceof Error ? error.message : 'Error de red con PayPal';
      throw new BadGatewayException(
        `Error comunicandose con PayPal Sandbox: ${msg}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private readHeader(
    headers: Record<string, string | string[] | undefined>,
    key: string,
  ): string | undefined {
    const target = key.toLowerCase();
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === target) {
        return Array.isArray(v) ? v[0]?.trim() : v?.trim();
      }
    }
    return undefined;
  }
}
