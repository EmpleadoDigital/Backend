import { Injectable } from '@nestjs/common';
import { PlanCode, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

@Injectable()
export class SubscriptionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByTenantId(tenantId: string) {
    return this.prisma.subscription.findUnique({
      where: { tenantId },
      include: { plan: true },
    });
  }

  findByPayPalSubscriptionId(paypalSubscriptionId: string) {
    return this.prisma.subscription.findUnique({
      where: { paypalSubscriptionId },
      include: { plan: true },
    });
  }

  findPlanByCode(code: PlanCode) {
    return this.prisma.plan.findUnique({
      where: { code },
    });
  }

  async updateSubscriptionTransaction(params: {
    tenantId: string;
    planId: string;
    status: SubscriptionStatus;
    paypalSubscriptionId: string | null;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    resetAiUsage?: boolean;
  }) {
    return this.prisma.$transaction(async (tx) => {
      return tx.subscription.update({
        where: { tenantId: params.tenantId },
        data: {
          planId: params.planId,
          status: params.status,
          paypalSubscriptionId: params.paypalSubscriptionId,
          currentPeriodStart: params.currentPeriodStart,
          currentPeriodEnd: params.currentPeriodEnd,
          ...(params.resetAiUsage ? { aiRequestsUsed: 0 } : {}),
        },
        include: { plan: true },
      });
    });
  }
}
