import { Injectable, NotFoundException } from '@nestjs/common';
import { PlanCode } from '@prisma/client';
import type {
  PlanDefinitionDto,
  PlanQuotaUsageItemDto,
  PlanUsageResponseDto,
} from '../dto/plans.dto.js';
import { PlanLimitReachedException } from '../errors/plan-limit-reached.exception.js';
import { PlansRepository } from '../repositories/plans.repository.js';
import type {
  PlanFeatureKey,
  PlanQuotaKey,
} from '../types/plan-features.type.js';

@Injectable()
export class PlansService {
  constructor(private readonly plansRepository: PlansRepository) {}

  async getPlans(): Promise<PlanDefinitionDto[]> {
    const plans = await this.plansRepository.findAllPlans();
    return plans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      monthlyPriceMxn: Number(p.monthlyPriceMxn),
      setupFeeMxn: Number(p.setupFeeMxn),
      maxUsers: p.maxUsers,
      maxResources: p.maxResources,
      maxAppointmentsMonth: p.maxAppointmentsMonth,
      maxCustomers: p.maxCustomers,
      maxProducts: p.maxProducts,
      maxAiRequestsMonth: p.maxAiRequestsMonth,
      features: (p.featuresJson as Record<string, boolean>) ?? {},
    }));
  }

  async getTenantUsage(tenantId: string): Promise<PlanUsageResponseDto> {
    const subscription =
      await this.plansRepository.findActiveTenantSubscription(tenantId);
    if (!subscription || !subscription.plan) {
      throw new NotFoundException(
        'No se encontro una suscripcion activa para el negocio',
      );
    }

    const plan = subscription.plan;
    const periodStart = subscription.currentPeriodStart;
    const periodEnd = subscription.currentPeriodEnd;

    const [
      resourcesCount,
      customersCount,
      productsCount,
      usersCount,
      appointmentsMonthCount,
    ] = await Promise.all([
      this.plansRepository.countActiveResources(tenantId),
      this.plansRepository.countCustomers(tenantId),
      this.plansRepository.countActiveProducts(tenantId),
      this.plansRepository.countActiveUsers(tenantId),
      this.plansRepository.countAppointmentsInPeriod(
        tenantId,
        periodStart,
        periodEnd,
      ),
    ]);

    const buildQuotaItem = (
      usage: number,
      limit: number | null,
    ): PlanQuotaUsageItemDto => {
      const isExceeded = limit !== null && usage >= limit;
      const percentage =
        limit !== null && limit > 0
          ? Number(((usage / limit) * 100).toFixed(1))
          : null;
      return {
        currentUsage: usage,
        limit,
        isExceeded,
        percentage,
      };
    };

    return {
      tenantId,
      plan: {
        code: plan.code,
        name: plan.name,
      },
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      quotas: {
        resources: buildQuotaItem(resourcesCount, plan.maxResources),
        customers: buildQuotaItem(customersCount, plan.maxCustomers),
        products: buildQuotaItem(productsCount, plan.maxProducts),
        appointmentsMonth: buildQuotaItem(
          appointmentsMonthCount,
          plan.maxAppointmentsMonth,
        ),
        aiRequestsMonth: buildQuotaItem(
          subscription.aiRequestsUsed,
          plan.maxAiRequestsMonth,
        ),
        users: buildQuotaItem(usersCount, plan.maxUsers),
      },
      features: (plan.featuresJson as Record<string, boolean>) ?? {},
    };
  }

  async validateFeature(
    tenantId: string,
    feature: PlanFeatureKey,
  ): Promise<void> {
    const subscription =
      await this.plansRepository.findActiveTenantSubscription(tenantId);
    if (!subscription || !subscription.plan) {
      throw new NotFoundException(
        'Suscripcion activa no encontrada para validar funciones del plan',
      );
    }

    const plan = subscription.plan;
    const features = (plan.featuresJson as Record<string, boolean>) ?? {};

    if (!features[feature]) {
      const requiredPlan = this.getRequiredPlanForFeature(feature);
      throw new PlanLimitReachedException({
        feature,
        currentPlan: plan.code,
        requiredPlan,
        currentUsage: 0,
        limit: 0,
        message: `La funcionalidad '${feature}' requiere actualizar al plan ${requiredPlan}`,
      });
    }
  }

  async validateQuota(tenantId: string, quota: PlanQuotaKey): Promise<void> {
    const subscription =
      await this.plansRepository.findActiveTenantSubscription(tenantId);
    if (!subscription || !subscription.plan) {
      throw new NotFoundException(
        'Suscripcion activa no encontrada para validar cuotas del plan',
      );
    }

    const plan = subscription.plan;
    const nextPlan = plan.code === PlanCode.FREE ? PlanCode.BASIC : PlanCode.PRO;

    switch (quota) {
      case 'resources': {
        const usage = await this.plansRepository.countActiveResources(tenantId);
        if (usage >= plan.maxResources) {
          throw new PlanLimitReachedException({
            feature: 'resources',
            currentPlan: plan.code,
            requiredPlan: nextPlan,
            currentUsage: usage,
            limit: plan.maxResources,
            message: `Limite de recursos alcanzado (${usage}/${plan.maxResources}). Requiere plan ${nextPlan}`,
          });
        }
        break;
      }
      case 'customers': {
        if (plan.maxCustomers !== null) {
          const usage = await this.plansRepository.countCustomers(tenantId);
          if (usage >= plan.maxCustomers) {
            throw new PlanLimitReachedException({
              feature: 'customers',
              currentPlan: plan.code,
              requiredPlan: nextPlan,
              currentUsage: usage,
              limit: plan.maxCustomers,
              message: `Limite de clientes alcanzado (${usage}/${plan.maxCustomers}). Requiere plan ${nextPlan}`,
            });
          }
        }
        break;
      }
      case 'products': {
        if (plan.maxProducts !== null) {
          const usage =
            await this.plansRepository.countActiveProducts(tenantId);
          if (usage >= plan.maxProducts) {
            throw new PlanLimitReachedException({
              feature: 'products',
              currentPlan: plan.code,
              requiredPlan: nextPlan,
              currentUsage: usage,
              limit: plan.maxProducts,
              message: `Limite de productos alcanzado (${usage}/${plan.maxProducts}). Requiere plan ${nextPlan}`,
            });
          }
        }
        break;
      }
      case 'appointments': {
        if (plan.maxAppointmentsMonth !== null) {
          const usage = await this.plansRepository.countAppointmentsInPeriod(
            tenantId,
            subscription.currentPeriodStart,
            subscription.currentPeriodEnd,
          );
          if (usage >= plan.maxAppointmentsMonth) {
            throw new PlanLimitReachedException({
              feature: 'appointments',
              currentPlan: plan.code,
              requiredPlan: nextPlan,
              currentUsage: usage,
              limit: plan.maxAppointmentsMonth,
              message: `Limite mensual de citas alcanzado (${usage}/${plan.maxAppointmentsMonth}). Requiere plan ${nextPlan}`,
            });
          }
        }
        break;
      }
      case 'ai_requests': {
        if (plan.maxAiRequestsMonth > 0) {
          const usage = subscription.aiRequestsUsed;
          if (usage >= plan.maxAiRequestsMonth) {
            throw new PlanLimitReachedException({
              feature: 'ai_requests',
              currentPlan: plan.code,
              requiredPlan: nextPlan,
              currentUsage: usage,
              limit: plan.maxAiRequestsMonth,
              message: `Limite de peticiones IA del mes alcanzado (${usage}/${plan.maxAiRequestsMonth}). Requiere plan ${nextPlan}`,
            });
          }
        } else if (plan.maxAiRequestsMonth === 0) {
          throw new PlanLimitReachedException({
            feature: 'ai_requests',
            currentPlan: plan.code,
            requiredPlan: PlanCode.BASIC,
            currentUsage: 0,
            limit: 0,
            message: `El plan actual no incluye peticiones de IA. Requiere plan BASIC o PRO`,
          });
        }
        break;
      }
      case 'users': {
        const usage = await this.plansRepository.countActiveUsers(tenantId);
        if (usage >= plan.maxUsers) {
          throw new PlanLimitReachedException({
            feature: 'users',
            currentPlan: plan.code,
            requiredPlan: nextPlan,
            currentUsage: usage,
            limit: plan.maxUsers,
            message: `Limite de usuarios alcanzado (${usage}/${plan.maxUsers}). Requiere plan ${nextPlan}`,
          });
        }
        break;
      }
    }
  }

  private getRequiredPlanForFeature(feature: PlanFeatureKey): PlanCode {
    const proOnlyFeatures: PlanFeatureKey[] = [
      'copilot_full',
      'payment_reminders',
      'multi_user',
      'promotions_campaign',
      'google_calendar_multi',
      'advanced_analytics',
    ];
    if (proOnlyFeatures.includes(feature)) {
      return PlanCode.PRO;
    }
    return PlanCode.BASIC;
  }
}
