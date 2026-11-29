import { Injectable } from '@nestjs/common';
import { PlanCode, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

@Injectable()
export class PlansRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAllPlans() {
    return this.prisma.plan.findMany({
      orderBy: { monthlyPriceMxn: 'asc' },
    });
  }

  async findPlanByCode(code: PlanCode) {
    return this.prisma.plan.findUnique({
      where: { code },
    });
  }

  async findActiveTenantSubscription(tenantId: string) {
    return this.prisma.subscription.findFirst({
      where: {
        tenantId,
        status: SubscriptionStatus.ACTIVE,
      },
      include: {
        plan: true,
      },
    });
  }

  async countActiveResources(tenantId: string): Promise<number> {
    return this.prisma.resource.count({
      where: { tenantId, isActive: true },
    });
  }

  async countCustomers(tenantId: string): Promise<number> {
    return this.prisma.customer.count({
      where: { tenantId },
    });
  }

  async countActiveProducts(tenantId: string): Promise<number> {
    return this.prisma.product.count({
      where: { tenantId, isActive: true },
    });
  }

  async countActiveUsers(tenantId: string): Promise<number> {
    return this.prisma.user.count({
      where: { tenantId, isActive: true },
    });
  }

  async countAppointmentsInPeriod(
    tenantId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<number> {
    return this.prisma.appointment.count({
      where: {
        tenantId,
        createdAt: {
          gte: periodStart,
          lte: periodEnd,
        },
      },
    });
  }
}
