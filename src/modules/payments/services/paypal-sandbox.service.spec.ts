import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../../../core/config/app-config.service.js';
import { PayPalSandboxService } from './paypal-sandbox.service.js';

function createConfig(overrides: Partial<AppConfigService> = {}): AppConfigService {
  return {
    paypalMode: 'sandbox',
    paypalClientId: 'pp-client-id',
    paypalClientSecret: 'pp-client-secret',
    paypalWebhookId: 'WH-123456',
    frontendUrl: 'http://localhost:5173',
    ...overrides,
  } as AppConfigService;
}

describe('PayPalSandboxService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('caches OAuth2 token and creates a MXN order returning approvalUrl', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({ access_token: 'tok_sandbox_1', expires_in: 3600 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            id: 'ORDER_123',
            status: 'CREATED',
            links: [
              { rel: 'self', href: 'https://api-m.sandbox.paypal.com/self' },
              {
                rel: 'approve',
                href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER_123',
              },
            ],
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            id: 'ORDER_456',
            status: 'CREATED',
            links: [
              {
                rel: 'payer-action',
                href: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER_456',
              },
            ],
          }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const service = new PayPalSandboxService(createConfig());
    const first = await service.createOrder({
      amount: 350,
      currency: 'MXN',
      description: 'Corte clasico',
      referenceId: 'pay_1',
      returnUrl: 'http://localhost:5173/pay/pay_1',
      cancelUrl: 'http://localhost:5173/pay/pay_1?cancel=1',
    });

    const second = await service.createOrder({
      amount: 200,
      description: 'Barba',
      referenceId: 'pay_2',
      returnUrl: 'http://localhost:5173/pay/pay_2',
      cancelUrl: 'http://localhost:5173/pay/pay_2?cancel=1',
    });

    expect(first).toEqual({
      orderId: 'ORDER_123',
      status: 'CREATED',
      approvalUrl: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER_123',
    });
    expect(second.orderId).toBe('ORDER_456');
    // OAuth endpoint called only once thanks to token caching
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api-m.sandbox.paypal.com/v1/oauth2/token',
    );
  });

  it('captures an approved PayPal order and returns captureId', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({ access_token: 'tok_sandbox_1', expires_in: 3600 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            id: 'ORDER_999',
            status: 'COMPLETED',
            purchase_units: [
              {
                payments: {
                  captures: [
                    {
                      id: 'CAP_777',
                      status: 'COMPLETED',
                      amount: { value: '250.00', currency_code: 'MXN' },
                    },
                  ],
                },
              },
            ],
          }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const service = new PayPalSandboxService(createConfig());
    const result = await service.captureOrder('ORDER_999');

    expect(result).toEqual({
      orderId: 'ORDER_999',
      captureId: 'CAP_777',
      status: 'COMPLETED',
      amount: 250,
      currency: 'MXN',
    });
  });

  it('verifies webhook signature against /v1/notifications/verify-webhook-signature', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({ access_token: 'tok_sandbox_1', expires_in: 3600 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ verification_status: 'SUCCESS' }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const service = new PayPalSandboxService(createConfig());
    const valid = await service.verifyWebhookSignature({
      headers: {
        'paypal-auth-algo': 'SHA256withRSA',
        'paypal-cert-url': 'https://api.sandbox.paypal.com/cert.pem',
        'paypal-transmission-id': 'tx-1',
        'paypal-transmission-sig': 'sig-abc',
        'paypal-transmission-time': '2026-12-01T20:00:00Z',
      },
      webhookEvent: { event_type: 'PAYMENT.CAPTURE.COMPLETED' },
    });

    const missingHeaders = await service.verifyWebhookSignature({
      headers: {},
      webhookEvent: { event_type: 'PAYMENT.CAPTURE.COMPLETED' },
    });

    expect(valid).toBe(true);
    expect(missingHeaders).toBe(false);
  });
});
