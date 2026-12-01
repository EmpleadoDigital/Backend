import { BadRequestException } from '@nestjs/common';
import { PlanCode, SubscriptionStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../../../core/config/app-config.service.js';
import type { RealtimeService } from '../../../core/realtime/realtime.service.js';
import type { PayPalSandboxService } from '../../payments/services/paypal-sandbox.service.js';
import type { PaymentsService } from '../../payments/services/payments.service.js';
import type { SubscriptionsRepository } from '../repositories/subscriptions.repository.js';
import { SubscriptionsService } from './subscriptions.service.js';

describe('SubscriptionsService (BE-37)', () => {
  let service: SubscriptionsService;
  let repository: {
    findByTenantId: ReturnType<typeof vi.fn>;
    findByPayPalSubscriptionId: ReturnType<typeof vi.fn>;
    findPlanByCode: ReturnType<typeof vi.fn>;
    updateSubscriptionTransaction: ReturnType<typeof vi.fn>;
  };
  let paypalSandbox: {
    isConfigured: ReturnType<typeof vi.fn>;
    ensureBillingPlan: ReturnType<typeof vi.fn>;
    createSubscription: ReturnType<typeof vi.fn>;
    getSubscription: ReturnType<typeof vi.fn>;
    cancelSubscription: ReturnType<typeof vi.fn>;
    createOrder: ReturnType<typeof vi.fn>;
    captureOrder: ReturnType<typeof vi.fn>;
  };
  let paymentsService: {
    registerSubscriptionWebhookHandler: ReturnType<typeof vi.fn>;
  };
  let realtimeService: { emitToTenant: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    repository = {
      findByTenantId: vi.fn(),
      findByPayPalSubscriptionId: vi.fn(),
      findPlanByCode: vi.fn(),
      updateSubscriptionTransaction: vi.fn(),
    };
    paypalSandbox = {
      isConfigured: vi.fn(() => true),
      ensureBillingPlan: vi.fn(async () => 'P-PLAN-PRO'),
      createSubscription: vi.fn(async () => ({
        subscriptionId: 'I-SUB-PRO-1',
        status: 'APPROVAL_PENDING',
        approvalUrl: 'https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=1',
      })),
      getSubscription: vi.fn(),
      cancelSubscription: vi.fn(async () => undefined),
      createOrder: vi.fn(async () => ({
        orderId: 'PP-PLAN-ORDER-1',
        status: 'CREATED',
        approvalUrl: 'https://www.sandbox.paypal.com/checkoutnow?token=PP-PLAN-ORDER-1',
      })),
      captureOrder: vi.fn(async () => ({
        orderId: 'PP-PLAN-ORDER-1',
        captureId: 'CAP-PLAN-1',
        status: 'COMPLETED',
        amount: 1000,
        currency: 'MXN',
      })),
    };
    paymentsService = {
      registerSubscriptionWebhookHandler: vi.fn(),
    };
    realtimeService = { emitToTenant: vi.fn() };

    service = new SubscriptionsService(
      repository as unknown as SubscriptionsRepository,
      paypalSandbox as unknown as PayPalSandboxService,
      paymentsService as unknown as PaymentsService,
      realtimeService as unknown as RealtimeService,
      { frontendUrl: 'http://localhost:5173' } as AppConfigService,
    );
  });

  it('registers webhook handler on init and creates PayPal subscription for PRO with setupFee', async () => {
    service.onModuleInit();
    expect(paymentsService.registerSubscriptionWebhookHandler).toHaveBeenCalled();

    repository.findPlanByCode.mockResolvedValue({
      id: 'plan-pro-id',
      code: PlanCode.PRO,
      name: 'Pro',
      monthlyPriceMxn: 700,
      setupFeeMxn: 300,
    });

    const res = await service.createPayPalSubscription('tenant-1', {
      planCode: PlanCode.PRO,
    });

    expect(paypalSandbox.ensureBillingPlan).toHaveBeenCalledWith({
      planCode: PlanCode.PRO,
      planName: 'Pro',
      monthlyPriceMxn: 700,
      setupFeeMxn: 300,
    });
    expect(res.paypalSubscriptionId).toBe('I-SUB-PRO-1');
    expect(res.setupFeeMxn).toBe(300);
  });

  it('activates approved PayPal subscription, updates DB and emits subscription:updated', async () => {
    paypalSandbox.getSubscription.mockResolvedValue({
      id: 'I-SUB-PRO-1',
      status: 'ACTIVE',
      customId: 'tenant-1:PRO',
    });
    repository.findPlanByCode.mockResolvedValue({
      id: 'plan-pro-id',
      code: PlanCode.PRO,
      name: 'Pro',
    });
    repository.updateSubscriptionTransaction.mockResolvedValue({
      id: 'sub-1',
      tenantId: 'tenant-1',
      status: SubscriptionStatus.ACTIVE,
      paypalSubscriptionId: 'I-SUB-PRO-1',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(),
      plan: { code: PlanCode.PRO, name: 'Pro' },
    });

    const res = await service.activatePayPalSubscription('tenant-1', {
      paypalSubscriptionId: 'I-SUB-PRO-1',
    });

    expect(res.planCode).toBe(PlanCode.PRO);
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'tenant-1',
      'subscription:updated',
      expect.objectContaining({
        planCode: PlanCode.PRO,
        paypalSubscriptionId: 'I-SUB-PRO-1',
      }),
    );
  });

  it('downgrades to FREE on cancel while preserving history and handles BILLING.SUBSCRIPTION.CANCELLED webhook', async () => {
    repository.findByTenantId.mockResolvedValue({
      id: 'sub-1',
      tenantId: 'tenant-1',
      paypalSubscriptionId: 'I-SUB-PRO-1',
    });
    repository.findPlanByCode.mockResolvedValue({
      id: 'plan-free-id',
      code: PlanCode.FREE,
      name: 'Free',
    });
    repository.updateSubscriptionTransaction.mockResolvedValue({
      id: 'sub-1',
      tenantId: 'tenant-1',
      status: SubscriptionStatus.ACTIVE,
      paypalSubscriptionId: null,
      plan: { code: PlanCode.FREE, name: 'Free' },
    });

    const cancelRes = await service.cancelSubscription('tenant-1', {});
    expect(paypalSandbox.cancelSubscription).toHaveBeenCalledWith(
      'I-SUB-PRO-1',
      expect.any(String),
    );
    expect(cancelRes.downgradedToFree).toBe(true);
    expect(cancelRes.historyPreserved).toBe(true);

    repository.findByPayPalSubscriptionId.mockResolvedValue({
      id: 'sub-1',
      tenantId: 'tenant-1',
      plan: { code: PlanCode.PRO },
    });
    const hookRes = await service.handlePayPalWebhookEvent({
      event_type: 'BILLING.SUBSCRIPTION.CANCELLED',
      resource: { id: 'I-SUB-PRO-1' },
    });
    expect(hookRes).toEqual({
      handled: true,
      action: 'BILLING.SUBSCRIPTION.CANCELLED',
    });

    await expect(
      service.createPayPalSubscription('tenant-1', { planCode: PlanCode.FREE }),
    ).rejects.toThrow(BadRequestException);
  });

  it('creates PayPal v2 card order for PRO summing monthly price + setupFee', async () => {
    repository.findPlanByCode.mockResolvedValue({
      id: 'plan-pro-id',
      code: PlanCode.PRO,
      name: 'Pro',
      monthlyPriceMxn: 700,
      setupFeeMxn: 300,
    });

    const res = await service.createPayPalPlanOrder('tenant-1', {
      planCode: PlanCode.PRO,
    });

    expect(paypalSandbox.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 1000,
        currency: 'MXN',
        customId: 'tenant-1:PRO',
      }),
    );
    expect(res.paypalOrderId).toBe('PP-PLAN-ORDER-1');
    expect(res.amount).toBe(1000);
  });

  it('captures PayPal card order for BASIC/PRO, updates DB and emits subscription:updated', async () => {
    repository.findPlanByCode.mockResolvedValue({
      id: 'plan-pro-id',
      code: PlanCode.PRO,
      name: 'Pro',
    });
    repository.updateSubscriptionTransaction.mockResolvedValue({
      id: 'sub-1',
      tenantId: 'tenant-1',
      status: SubscriptionStatus.ACTIVE,
      paypalSubscriptionId: 'CAP-PLAN-1',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(),
      plan: { code: PlanCode.PRO, name: 'Pro' },
    });

    const res = await service.capturePayPalPlanOrder('tenant-1', {
      paypalOrderId: 'PP-PLAN-ORDER-1',
      planCode: PlanCode.PRO,
    });

    expect(paypalSandbox.captureOrder).toHaveBeenCalledWith('PP-PLAN-ORDER-1');
    expect(res.planCode).toBe(PlanCode.PRO);
    expect(res.paypalCaptureId).toBe('CAP-PLAN-1');
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'tenant-1',
      'subscription:updated',
      expect.objectContaining({
        planCode: PlanCode.PRO,
        paypalSubscriptionId: 'CAP-PLAN-1',
      }),
    );
  });
});
