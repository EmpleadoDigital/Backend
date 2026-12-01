import { Injectable, NotFoundException } from '@nestjs/common';
import {
  MessageDeliveryStatus,
  MessageDirection,
  PlanCode,
  Prisma,
  SecurityEventType,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import type {
  AdminSecurityLogsQueryDto,
  AdminTenantsQueryDto,
} from '../dto/admin.dto.js';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class AdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  async getPlatformMetrics() {
    const totalTenants = await this.prisma.tenant.count();
    const activeTenants = await this.prisma.tenant.count({
      where: { isActive: true },
    });

    const businessTypeGroups = await this.prisma.tenant.groupBy({
      by: ['businessType'],
      _count: { id: true },
    });

    const subscriptions = await this.prisma.subscription.findMany({
      include: {
        plan: { select: { code: true, name: true, monthlyPriceMxn: true } },
        tenant: { select: { isActive: true } },
      },
    });

    let mrrMxn = 0;
    let activeSubscriptions = 0;
    let cancelledSubscriptions = 0;
    const planDistribution = new Map<PlanCode, number>([
      [PlanCode.FREE, 0],
      [PlanCode.BASIC, 0],
      [PlanCode.PRO, 0],
    ]);

    for (const sub of subscriptions) {
      planDistribution.set(
        sub.plan.code,
        (planDistribution.get(sub.plan.code) ?? 0) + 1,
      );
      if (sub.status === SubscriptionStatus.CANCELLED) {
        cancelledSubscriptions++;
      }
      if (sub.tenant.isActive && sub.status === SubscriptionStatus.ACTIVE) {
        activeSubscriptions++;
        mrrMxn += Number(sub.plan.monthlyPriceMxn);
      }
    }

    const churnRatePercent =
      subscriptions.length > 0
        ? Number(
            ((cancelledSubscriptions / subscriptions.length) * 100).toFixed(2),
          )
        : 0;

    const aiAgg = await this.prisma.agentExecutionLog.aggregate({
      _count: { id: true },
      _sum: {
        inputTokens: true,
        outputTokens: true,
      },
    });

    const totalMessages = await this.prisma.messageLog.count();
    const outboundMessages = await this.prisma.messageLog.count({
      where: { direction: MessageDirection.OUTBOUND },
    });
    const inboundMessages = await this.prisma.messageLog.count({
      where: { direction: MessageDirection.INBOUND },
    });
    const failedMessages = await this.prisma.messageLog.count({
      where: { deliveryStatus: MessageDeliveryStatus.FAILED },
    });

    return {
      tenants: {
        total: totalTenants,
        active: activeTenants,
        inactive: totalTenants - activeTenants,
      },
      subscriptions: {
        active: activeSubscriptions,
        cancelled: cancelledSubscriptions,
        mrrMxn: Number(mrrMxn.toFixed(2)),
        churnRatePercent,
      },
      byPlan: Array.from(planDistribution.entries()).map(([code, count]) => ({
        planCode: code,
        count,
      })),
      byBusinessType: businessTypeGroups.map((g) => ({
        businessType: g.businessType,
        count: g._count.id,
      })),
      aiUsage: {
        executionsCount: aiAgg._count.id,
        inputTokens: aiAgg._sum.inputTokens ?? 0,
        outputTokens: aiAgg._sum.outputTokens ?? 0,
        totalTokens:
          (aiAgg._sum.inputTokens ?? 0) + (aiAgg._sum.outputTokens ?? 0),
      },
      whatsappUsage: {
        totalMessages,
        outboundMessages,
        inboundMessages,
        failedMessages,
      },
    };
  }

  async listTenants(query: AdminTenantsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.TenantWhereInput = {
      ...(typeof query.isActive === 'boolean'
        ? { isActive: query.isActive }
        : {}),
      ...(query.businessType ? { businessType: query.businessType } : {}),
      ...(query.planCode
        ? { subscription: { plan: { code: query.planCode } } }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const items = await this.prisma.tenant.findMany({
      where,
      include: {
        subscription: {
          include: {
            plan: {
              select: {
                id: true,
                code: true,
                name: true,
                monthlyPriceMxn: true,
              },
            },
          },
        },
        _count: {
          select: {
            users: true,
            customers: true,
            appointments: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    });

    const total = await this.prisma.tenant.count({ where });

    return {
      data: items.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        businessType: t.businessType,
        isActive: t.isActive,
        onboardingCompleted: t.onboardingCompleted,
        createdAt: t.createdAt,
        planCode: t.subscription?.plan.code ?? null,
        planName: t.subscription?.plan.name ?? null,
        subscriptionStatus: t.subscription?.status ?? null,
        aiRequestsUsed: t.subscription?.aiRequestsUsed ?? 0,
        counts: t._count,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async updateTenantOverride(params: {
    tenantId: string;
    actorUserId: string;
    ipAddress?: string;
    planCode?: PlanCode;
    isActive?: boolean;
    subscriptionStatus?: SubscriptionStatus;
    reason?: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.tenant.findUnique({
        where: { id: params.tenantId },
        include: { subscription: { include: { plan: true } } },
      });

      if (!existing) {
        throw new NotFoundException('Negocio (tenant) no encontrado');
      }

      let nextPlanId = existing.subscription?.planId;
      let nextPlanCode = existing.subscription?.plan.code ?? null;
      if (params.planCode) {
        const targetPlan = await tx.plan.findUnique({
          where: { code: params.planCode },
        });
        if (!targetPlan) {
          throw new NotFoundException(`Plan '${params.planCode}' no encontrado`);
        }
        nextPlanId = targetPlan.id;
        nextPlanCode = targetPlan.code;
      }

      const updatedTenant =
        typeof params.isActive === 'boolean'
          ? await tx.tenant.update({
              where: { id: existing.id },
              data: { isActive: params.isActive },
            })
          : existing;

      let updatedSubscription = existing.subscription;
      if (
        existing.subscription &&
        (nextPlanId !== existing.subscription.planId || params.subscriptionStatus)
      ) {
        const now = new Date();
        updatedSubscription = await tx.subscription.update({
          where: { id: existing.subscription.id },
          data: {
            ...(nextPlanId ? { planId: nextPlanId } : {}),
            ...(params.subscriptionStatus
              ? { status: params.subscriptionStatus }
              : {}),
            currentPeriodStart: now,
            currentPeriodEnd: new Date(now.getTime() + THIRTY_DAYS_MS),
          },
          include: { plan: true },
        });
      }

      await tx.securityAuditLog.create({
        data: {
          tenantId: existing.id,
          userId: params.actorUserId,
          eventType: SecurityEventType.SECRET_UPDATED,
          ipAddress: params.ipAddress ?? null,
          metadataJson: {
            action: 'SUPER_ADMIN_TENANT_OVERRIDE',
            previousPlanCode: existing.subscription?.plan.code ?? null,
            nextPlanCode,
            previousIsActive: existing.isActive,
            nextIsActive: updatedTenant.isActive,
            previousSubscriptionStatus: existing.subscription?.status ?? null,
            nextSubscriptionStatus: updatedSubscription?.status ?? null,
            reason: params.reason ?? null,
          },
        },
      });

      return {
        id: updatedTenant.id,
        name: updatedTenant.name,
        slug: updatedTenant.slug,
        isActive: updatedTenant.isActive,
        planCode: updatedSubscription?.plan.code ?? nextPlanCode,
        subscriptionStatus: updatedSubscription?.status ?? null,
        planChanged: Boolean(
          params.planCode ||
            params.subscriptionStatus ||
            typeof params.isActive === 'boolean',
        ),
      };
    });
  }

  async listSecurityLogs(query: AdminSecurityLogsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 30;
    const skip = (page - 1) * limit;

    const where: Prisma.SecurityAuditLogWhereInput = {
      ...(query.eventType ? { eventType: query.eventType } : {}),
      ...(query.tenantId?.trim() ? { tenantId: query.tenantId.trim() } : {}),
      ...(query.userId?.trim() ? { userId: query.userId.trim() } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };

    const items = await this.prisma.securityAuditLog.findMany({
      where,
      include: {
        user: { select: { id: true, email: true, role: true } },
        tenant: { select: { id: true, name: true, slug: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    });

    const total = await this.prisma.securityAuditLog.count({ where });

    return {
      data: items,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }
}
