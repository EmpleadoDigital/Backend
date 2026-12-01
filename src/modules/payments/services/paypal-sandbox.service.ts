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
  customId?: string;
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

export interface EnsureBillingPlanInput {
  planCode: string;
  planName: string;
  monthlyPriceMxn: number;
  setupFeeMxn?: number;
}

export interface CreatePayPalSubscriptionInput {
  paypalPlanId: string;
  tenantId: string;
  planCode: string;
  returnUrl: string;
  cancelUrl: string;
}

export interface CreatePayPalSubscriptionResult {
  subscriptionId: string;
  status: string;
  approvalUrl: string;
}

export interface PayPalSubscriptionDetails {
  id: string;
  status: string;
  planId?: string;
  customId?: string;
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
  private cachedProductId: string | null = null;
  private readonly cachedPlanIds = new Map<string, string>();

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
          ...(input.customId ? { custom_id: input.customId } : {}),
          description: input.description.slice(0, 127),
          amount: {
            currency_code: currency,
            value,
          },
        },
      ],
      application_context: {
        brand_name: 'Empleado Digital',
        landing_page: 'BILLING',
        shipping_preference: 'NO_SHIPPING',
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

  async ensureBillingPlan(input: EnsureBillingPlanInput): Promise<string> {
    const cacheKey = `${input.planCode}:${input.monthlyPriceMxn}:${input.setupFeeMxn ?? 0}`;
    const existingPlanId = this.cachedPlanIds.get(cacheKey);
    if (existingPlanId) {
      return existingPlanId;
    }

    const token = await this.getAccessToken();
    if (!this.cachedProductId) {
      const product = await this.requestJson<{ id: string }>(
        '/v1/catalogs/products',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: 'Empleado Digital SaaS',
            description: 'Suscripcion mensual plataforma Empleado Digital',
            type: 'SERVICE',
            category: 'SOFTWARE',
          }),
        },
      );
      if (!product.id) {
        throw new BadGatewayException(
          'PayPal Sandbox no devolvio ID de producto SaaS',
        );
      }
      this.cachedProductId = product.id;
    }

    const setupFee = Number(input.setupFeeMxn ?? 0);
    const planPayload: Record<string, unknown> = {
      product_id: this.cachedProductId,
      name: `Empleado Digital ${input.planName}`,
      description: `Plan ${input.planCode} mensual en MXN`,
      status: 'ACTIVE',
      billing_cycles: [
        {
          frequency: { interval_unit: 'MONTH', interval_count: 1 },
          tenure_type: 'REGULAR',
          sequence: 1,
          total_cycles: 0,
          pricing_scheme: {
            fixed_price: {
              value: Number(input.monthlyPriceMxn).toFixed(2),
              currency_code: 'MXN',
            },
          },
        },
      ],
      payment_preferences: {
        auto_bill_outstanding: true,
        payment_failure_threshold: 3,
        ...(setupFee > 0
          ? {
              setup_fee: {
                value: setupFee.toFixed(2),
                currency_code: 'MXN',
              },
              setup_fee_failure_action: 'CANCEL',
            }
          : {}),
      },
    };

    const plan = await this.requestJson<{ id: string }>('/v1/billing/plans', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(planPayload),
    });

    if (!plan.id) {
      throw new BadGatewayException(
        'PayPal Sandbox no devolvio ID de plan de suscripcion',
      );
    }

    this.cachedPlanIds.set(cacheKey, plan.id);
    return plan.id;
  }

  async createSubscription(
    input: CreatePayPalSubscriptionInput,
  ): Promise<CreatePayPalSubscriptionResult> {
    const token = await this.getAccessToken();
    const res = await this.requestJson<{
      id: string;
      status: string;
      links?: PayPalLink[];
    }>('/v1/billing/subscriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        plan_id: input.paypalPlanId,
        custom_id: `${input.tenantId}:${input.planCode}`,
        application_context: {
          brand_name: 'Empleado Digital',
          user_action: 'SUBSCRIBE_NOW',
          return_url: input.returnUrl,
          cancel_url: input.cancelUrl,
        },
      }),
    });

    const approve =
      res.links?.find((link) => link.rel === 'approve') ??
      res.links?.find((link) => link.rel === 'payer-action');

    if (!res.id || !approve?.href) {
      throw new BadGatewayException(
        'PayPal Sandbox no devolvio suscripcion o approvalUrl valida',
      );
    }

    return {
      subscriptionId: res.id,
      status: res.status,
      approvalUrl: approve.href,
    };
  }

  async getSubscription(
    paypalSubscriptionId: string,
  ): Promise<PayPalSubscriptionDetails> {
    const token = await this.getAccessToken();
    const res = await this.requestJson<{
      id: string;
      status: string;
      plan_id?: string;
      custom_id?: string;
    }>(`/v1/billing/subscriptions/${encodeURIComponent(paypalSubscriptionId)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    return {
      id: res.id,
      status: res.status,
      planId: res.plan_id,
      customId: res.custom_id,
    };
  }

  async cancelSubscription(
    paypalSubscriptionId: string,
    reason = 'Cancelado por el propietario desde Empleado Digital',
  ): Promise<void> {
    const token = await this.getAccessToken();
    await this.requestJson<unknown>(
      `/v1/billing/subscriptions/${encodeURIComponent(paypalSubscriptionId)}/cancel`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ reason }),
      },
    );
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
