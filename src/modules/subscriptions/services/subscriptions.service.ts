import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { PlanCode, SubscriptionStatus } from '@prisma/client';
import { AppConfigService } from '../../../core/config/app-config.service.js';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import { PayPalSandboxService } from '../../payments/services/paypal-sandbox.service.js';
import { PaymentsService } from '../../payments/services/payments.service.js';
import type {
  ActivatePayPalSubscriptionDto,
  CancelSubscriptionDto,
  CapturePayPalSubscriptionOrderDto,
  CreatePayPalSubscriptionDto,
} from '../dto/subscriptions.dto.js';
import { SubscriptionsRepository } from '../repositories/subscriptions.repository.js';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class SubscriptionsService implements OnModuleInit {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    private readonly repository: SubscriptionsRepository,
    private readonly paypalSandbox: PayPalSandboxService,
    private readonly paymentsService: PaymentsService,
    private readonly realtimeService: RealtimeService,
    private readonly appConfig: AppConfigService,
  ) {}

  onModuleInit(): void {
    this.paymentsService.registerSubscriptionWebhookHandler((event) =>
      this.handlePayPalWebhookEvent(event),
    );
  }

  async getCurrentSubscription(tenantId: string) {
    const subscription = await this.repository.findByTenantId(tenantId);
    if (!subscription) {
      throw new NotFoundException('Suscripcion no encontrada');
    }

    return {
      id: subscription.id,
      tenantId: subscription.tenantId,
      status: subscription.status,
      paypalSubscriptionId: subscription.paypalSubscriptionId,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      aiRequestsUsed: subscription.aiRequestsUsed,
      plan: {
        id: subscription.plan.id,
        code: subscription.plan.code,
        name: subscription.plan.name,
        monthlyPriceMxn: Number(subscription.plan.monthlyPriceMxn),
        setupFeeMxn: Number(subscription.plan.setupFeeMxn),
        features: (subscription.plan.featuresJson as Record<string, boolean>) ?? {},
      },
    };
  }

  async createPayPalSubscription(
    tenantId: string,
    dto: CreatePayPalSubscriptionDto,
  ) {
    if (dto.planCode === PlanCode.FREE) {
      throw new BadRequestException(
        'Para cambiar al plan FREE utiliza POST /api/subscriptions/cancel',
      );
    }

    const plan = await this.repository.findPlanByCode(dto.planCode);
    if (!plan) {
      throw new NotFoundException(`Plan '${dto.planCode}' no encontrado`);
    }

    const monthlyPriceMxn = Number(plan.monthlyPriceMxn);
    const setupFeeMxn = Number(plan.setupFeeMxn);

    const paypalPlanId = await this.paypalSandbox.ensureBillingPlan({
      planCode: plan.code,
      planName: plan.name,
      monthlyPriceMxn,
      setupFeeMxn,
    });

    const frontendBase = this.appConfig.frontendUrl.replace(/\/+$/, '');
    const returnUrl =
      dto.returnUrl?.trim() ||
      `${frontendBase}/settings/billing?subscription=approved&plan=${plan.code}`;
    const cancelUrl =
      dto.cancelUrl?.trim() ||
      `${frontendBase}/settings/billing?subscription=cancelled&plan=${plan.code}`;

    const created = await this.paypalSandbox.createSubscription({
      paypalPlanId,
      tenantId,
      planCode: plan.code,
      returnUrl,
      cancelUrl,
    });

    return {
      paypalSubscriptionId: created.subscriptionId,
      paypalPlanId,
      approvalUrl: created.approvalUrl,
      status: created.status,
      planCode: plan.code,
      monthlyPriceMxn,
      setupFeeMxn,
    };
  }

  async activatePayPalSubscription(
    tenantId: string,
    dto: ActivatePayPalSubscriptionDto,
  ) {
    const ppSub = await this.paypalSandbox.getSubscription(
      dto.paypalSubscriptionId.trim(),
    );

    if (
      ppSub.status !== 'ACTIVE' &&
      ppSub.status !== 'APPROVED'
    ) {
      throw new BadRequestException(
        `La suscripcion '${ppSub.id}' aun no esta aprobada/activa en PayPal (status=${ppSub.status})`,
      );
    }

    let resolvedPlanCode = dto.planCode;
    if (!resolvedPlanCode && ppSub.customId) {
      const parts = ppSub.customId.split(':');
      const candidate = parts[1] as PlanCode | undefined;
      if (candidate === PlanCode.BASIC || candidate === PlanCode.PRO) {
        resolvedPlanCode = candidate;
      }
    }

    if (!resolvedPlanCode || resolvedPlanCode === PlanCode.FREE) {
      throw new BadRequestException(
        'No se pudo determinar el plan contratado (BASIC o PRO)',
      );
    }

    const targetPlan = await this.repository.findPlanByCode(resolvedPlanCode);
    if (!targetPlan) {
      throw new NotFoundException(`Plan '${resolvedPlanCode}' no encontrado`);
    }

    const now = new Date();
    const updated = await this.repository.updateSubscriptionTransaction({
      tenantId,
      planId: targetPlan.id,
      status: SubscriptionStatus.ACTIVE,
      paypalSubscriptionId: ppSub.id,
      currentPeriodStart: now,
      currentPeriodEnd: new Date(now.getTime() + THIRTY_DAYS_MS),
      resetAiUsage: true,
    });

    this.realtimeService.emitToTenant(
      tenantId,
      REALTIME_EVENTS.SUBSCRIPTION_UPDATED,
      {
        subscriptionId: updated.id,
        planCode: updated.plan.code,
        status: updated.status,
        paypalSubscriptionId: updated.paypalSubscriptionId,
        currentPeriodEnd: updated.currentPeriodEnd,
      },
    );

    return {
      id: updated.id,
      tenantId: updated.tenantId,
      planCode: updated.plan.code,
      planName: updated.plan.name,
      status: updated.status,
      paypalSubscriptionId: updated.paypalSubscriptionId,
      currentPeriodStart: updated.currentPeriodStart,
      currentPeriodEnd: updated.currentPeriodEnd,
    };
  }

  async createPayPalPlanOrder(
    tenantId: string,
    dto: CreatePayPalSubscriptionDto,
  ) {
    if (dto.planCode === PlanCode.FREE) {
      throw new BadRequestException(
        'Para cambiar al plan FREE utiliza POST /api/subscriptions/cancel',
      );
    }

    const plan = await this.repository.findPlanByCode(dto.planCode);
    if (!plan) {
      throw new NotFoundException(`Plan '${dto.planCode}' no encontrado`);
    }

    const monthlyPriceMxn = Number(plan.monthlyPriceMxn);
    const setupFeeMxn = Number(plan.setupFeeMxn);
    const totalAmount = monthlyPriceMxn + setupFeeMxn;

    const frontendBase = this.appConfig.frontendUrl.replace(/\/+$/, '');
    const returnUrl =
      dto.returnUrl?.trim() ||
      `${frontendBase}/settings/billing?subscription=approved&plan=${plan.code}`;
    const cancelUrl =
      dto.cancelUrl?.trim() ||
      `${frontendBase}/settings/billing?subscription=cancelled&plan=${plan.code}`;

    const order = await this.paypalSandbox.createOrder({
      amount: totalAmount,
      currency: 'MXN',
      description: `Empleado Digital - Plan ${plan.name}`,
      referenceId: `sub_${tenantId.slice(0, 12)}_${plan.code}`,
      customId: `${tenantId}:${plan.code}`,
      returnUrl,
      cancelUrl,
    });

    return {
      paypalOrderId: order.orderId,
      status: order.status,
      planCode: plan.code,
      planName: plan.name,
      amount: totalAmount,
      currency: 'MXN',
      monthlyPriceMxn,
      setupFeeMxn,
    };
  }

  async capturePayPalPlanOrder(
    tenantId: string,
    dto: CapturePayPalSubscriptionOrderDto,
  ) {
    if (!dto.planCode || dto.planCode === PlanCode.FREE) {
      throw new BadRequestException(
        'Debes indicar un plan valido (BASIC o PRO) para activar la suscripcion',
      );
    }

    const targetPlan = await this.repository.findPlanByCode(dto.planCode);
    if (!targetPlan) {
      throw new NotFoundException(`Plan '${dto.planCode}' no encontrado`);
    }

    const capture = await this.paypalSandbox.captureOrder(
      dto.paypalOrderId.trim(),
    );

    const now = new Date();
    const updated = await this.repository.updateSubscriptionTransaction({
      tenantId,
      planId: targetPlan.id,
      status: SubscriptionStatus.ACTIVE,
      paypalSubscriptionId: capture.captureId || capture.orderId,
      currentPeriodStart: now,
      currentPeriodEnd: new Date(now.getTime() + THIRTY_DAYS_MS),
      resetAiUsage: true,
    });

    this.realtimeService.emitToTenant(
      tenantId,
      REALTIME_EVENTS.SUBSCRIPTION_UPDATED,
      {
        subscriptionId: updated.id,
        planCode: updated.plan.code,
        status: updated.status,
        paypalSubscriptionId: updated.paypalSubscriptionId,
        currentPeriodEnd: updated.currentPeriodEnd,
      },
    );

    return {
      id: updated.id,
      tenantId: updated.tenantId,
      planCode: updated.plan.code,
      planName: updated.plan.name,
      status: updated.status,
      paypalOrderId: capture.orderId,
      paypalCaptureId: capture.captureId,
      amount: capture.amount,
      currency: capture.currency,
      currentPeriodStart: updated.currentPeriodStart,
      currentPeriodEnd: updated.currentPeriodEnd,
    };
  }

  async cancelSubscription(
    tenantId: string,
    dto: CancelSubscriptionDto = {},
  ) {
    const current = await this.repository.findByTenantId(tenantId);
    if (!current) {
      throw new NotFoundException('Suscripcion no encontrada');
    }

    if (current.paypalSubscriptionId && this.paypalSandbox.isConfigured()) {
      try {
        await this.paypalSandbox.cancelSubscription(
          current.paypalSubscriptionId,
          dto.reason?.trim() ||
            'Cancelacion de suscripcion solicitada por el propietario',
        );
      } catch (error: unknown) {
        const msg =
          error instanceof Error ? error.message : 'Error cancelando en PayPal';
        this.logger.warn(
          `No se pudo cancelar en PayPal Sandbox (${current.paypalSubscriptionId}): ${msg}`,
        );
      }
    }

    const freePlan = await this.repository.findPlanByCode(PlanCode.FREE);
    if (!freePlan) {
      throw new NotFoundException('Plan FREE no configurado en catalogo');
    }

    const now = new Date();
    const updated = await this.repository.updateSubscriptionTransaction({
      tenantId,
      planId: freePlan.id,
      status: SubscriptionStatus.ACTIVE,
      paypalSubscriptionId: null,
      currentPeriodStart: now,
      currentPeriodEnd: new Date(now.getTime() + THIRTY_DAYS_MS),
    });

    this.realtimeService.emitToTenant(
      tenantId,
      REALTIME_EVENTS.SUBSCRIPTION_UPDATED,
      {
        subscriptionId: updated.id,
        planCode: updated.plan.code,
        status: updated.status,
        paypalSubscriptionId: null,
        downgradedToFree: true,
      },
    );

    return {
      id: updated.id,
      tenantId: updated.tenantId,
      planCode: updated.plan.code,
      planName: updated.plan.name,
      status: updated.status,
      downgradedToFree: true,
      historyPreserved: true,
    };
  }

  async handlePayPalWebhookEvent(
    event: Record<string, unknown>,
  ): Promise<{ handled: boolean; action?: string }> {
    const eventType =
      typeof event.event_type === 'string' ? event.event_type : '';
    const resource = (event.resource ?? {}) as Record<string, unknown>;

    const paypalSubscriptionId =
      typeof resource.billing_agreement_id === 'string'
        ? resource.billing_agreement_id
        : typeof resource.id === 'string'
          ? resource.id
          : undefined;

    if (!paypalSubscriptionId) {
      return { handled: false, action: 'missing_subscription_id' };
    }

    if (
      eventType === 'BILLING.SUBSCRIPTION.ACTIVATED' ||
      eventType === 'PAYMENT.SALE.COMPLETED'
    ) {
      let existing = await this.repository.findByPayPalSubscriptionId(
        paypalSubscriptionId,
      );

      let tenantId = existing?.tenantId;
      let targetPlanId = existing?.planId;
      let targetPlanCode = existing?.plan.code;

      const customId =
        typeof resource.custom_id === 'string' ? resource.custom_id : undefined;
      if (!existing && customId) {
        const [rawTenantId, rawPlanCode] = customId.split(':');
        if (rawTenantId) {
          tenantId = rawTenantId;
          const sub = await this.repository.findByTenantId(rawTenantId);
          existing = sub;
          if (rawPlanCode === PlanCode.BASIC || rawPlanCode === PlanCode.PRO) {
            const targetPlan = await this.repository.findPlanByCode(rawPlanCode);
            if (targetPlan) {
              targetPlanId = targetPlan.id;
              targetPlanCode = targetPlan.code;
            }
          }
        }
      }

      if (!tenantId || !targetPlanId) {
        return { handled: false, action: 'subscription_not_matched' };
      }

      const now = new Date();
      const updated = await this.repository.updateSubscriptionTransaction({
        tenantId,
        planId: targetPlanId,
        status: SubscriptionStatus.ACTIVE,
        paypalSubscriptionId,
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + THIRTY_DAYS_MS),
      });

      this.realtimeService.emitToTenant(
        tenantId,
        REALTIME_EVENTS.SUBSCRIPTION_UPDATED,
        {
          subscriptionId: updated.id,
          planCode: targetPlanCode ?? updated.plan.code,
          status: updated.status,
          paypalSubscriptionId,
          source: 'paypal_webhook',
        },
      );

      return { handled: true, action: eventType };
    }

    if (
      eventType === 'BILLING.SUBSCRIPTION.CANCELLED' ||
      eventType === 'BILLING.SUBSCRIPTION.SUSPENDED'
    ) {
      const existing = await this.repository.findByPayPalSubscriptionId(
        paypalSubscriptionId,
      );
      if (!existing) {
        return { handled: false, action: 'subscription_not_matched' };
      }

      const freePlan = await this.repository.findPlanByCode(PlanCode.FREE);
      if (!freePlan) {
        return { handled: false, action: 'free_plan_missing' };
      }

      const now = new Date();
      const updated = await this.repository.updateSubscriptionTransaction({
        tenantId: existing.tenantId,
        planId: freePlan.id,
        status: SubscriptionStatus.CANCELLED,
        paypalSubscriptionId: null,
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + THIRTY_DAYS_MS),
      });

      this.realtimeService.emitToTenant(
        existing.tenantId,
        REALTIME_EVENTS.SUBSCRIPTION_UPDATED,
        {
          subscriptionId: updated.id,
          planCode: updated.plan.code,
          status: updated.status,
          paypalSubscriptionId: null,
          source: 'paypal_webhook',
        },
      );

      return { handled: true, action: eventType };
    }

    return { handled: false, action: 'ignored_event' };
  }
}
