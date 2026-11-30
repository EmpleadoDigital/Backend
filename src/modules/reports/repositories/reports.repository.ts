import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

@Injectable()
export class ReportsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async getOperationalRaw(tenantId: string, from: Date, to: Date) {
    const [appointments, payments, campaigns, salesAgg] = await Promise.all([
      this.prisma.appointment.findMany({
        where: {
          tenantId,
          startAt: { gte: from, lte: to },
        },
        select: {
          id: true,
          status: true,
          paymentStatus: true,
          priceTotal: true,
          amountPaid: true,
          recoveredFromSlot: true,
        },
      }),
      this.prisma.paymentRecord.findMany({
        where: {
          tenantId,
          createdAt: { gte: from, lte: to },
        },
        select: {
          id: true,
          amount: true,
          provider: true,
          status: true,
        },
      }),
      this.prisma.promotionCampaign.findMany({
        where: {
          tenantId,
          createdAt: { gte: from, lte: to },
        },
        select: {
          id: true,
          title: true,
          status: true,
          source: true,
          recipientsCount: true,
          bookingsConverted: true,
        },
      }),
      this.prisma.sale.aggregate({
        where: {
          tenantId,
          createdAt: { gte: from, lte: to },
        },
        _sum: { total: true },
        _count: { id: true },
      }),
    ]);

    return { appointments, payments, campaigns, salesAgg };
  }

  async getAiExecutionsCount(tenantId: string, from: Date, to: Date) {
    return this.prisma.agentExecutionLog.count({
      where: {
        tenantId,
        createdAt: { gte: from, lte: to },
      },
    });
  }
}
