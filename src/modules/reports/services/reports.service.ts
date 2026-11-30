import { Injectable } from '@nestjs/common';
import { AppointmentStatus, PaymentRecordStatus } from '@prisma/client';
import { PlansService } from '../../plans/services/plans.service.js';
import { ReportsRepository } from '../repositories/reports.repository.js';

@Injectable()
export class ReportsService {
  constructor(
    private readonly repository: ReportsRepository,
    private readonly plansService: PlansService,
  ) {}

  async getOperationalReport(tenantId: string, fromStr?: string, toStr?: string) {
    const to = toStr ? new Date(toStr) : new Date();
    const from = fromStr
      ? new Date(fromStr)
      : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [raw, usage] = await Promise.all([
      this.repository.getOperationalRaw(tenantId, from, to),
      this.plansService.getTenantUsage(tenantId),
    ]);

    const totalAppointments = raw.appointments.length;
    const confirmedCount = raw.appointments.filter(
      (a) =>
        a.status === AppointmentStatus.CONFIRMED ||
        a.status === AppointmentStatus.COMPLETED,
    ).length;
    const confirmationSentCount = raw.appointments.filter(
      (a) => a.status === AppointmentStatus.CONFIRMATION_SENT,
    ).length;
    const cancelledCount = raw.appointments.filter(
      (a) => a.status === AppointmentStatus.CANCELLED,
    ).length;
    const noShowCount = raw.appointments.filter(
      (a) => a.status === AppointmentStatus.NO_SHOW,
    ).length;
    const recoveredSlots = raw.appointments.filter(
      (a) => a.recoveredFromSlot,
    ).length;

    const paidAmount = raw.payments
      .filter((p) => p.status === PaymentRecordStatus.PAID)
      .reduce((acc, p) => acc + Number(p.amount), 0);
    const pendingBalance = raw.appointments
      .filter((a) => a.status !== AppointmentStatus.CANCELLED)
      .reduce(
        (acc, a) =>
          acc + Math.max(0, Number(a.priceTotal) - Number(a.amountPaid)),
        0,
      );

    const totalRecipients = raw.campaigns.reduce(
      (acc, c) => acc + c.recipientsCount,
      0,
    );
    const totalConverted = raw.campaigns.reduce(
      (acc, c) => acc + c.bookingsConverted,
      0,
    );

    return {
      period: {
        from: from.toISOString(),
        to: to.toISOString(),
      },
      planCode: usage.plan.code,
      confirmations: {
        totalAppointments,
        confirmedCount,
        confirmationSentCount,
        cancelledCount,
        noShowCount,
        confirmationRate:
          totalAppointments > 0
            ? Number(((confirmedCount / totalAppointments) * 100).toFixed(1))
            : 0,
      },
      payments: {
        restrictedByPlan: !usage.features.payment_reminders,
        paidRecordsCount: raw.payments.filter(
          (p) => p.status === PaymentRecordStatus.PAID,
        ).length,
        collectedAmountMxn: Number(paidAmount.toFixed(2)),
        pendingBalanceMxn: Number(pendingBalance.toFixed(2)),
      },
      promotions: {
        restrictedByPlan: !usage.features.promotions_campaign,
        campaignsCount: raw.campaigns.length,
        totalRecipients,
        bookingsConverted: totalConverted,
        recoveredSlots,
      },
      summary: {
        salesCount: raw.salesAgg._count.id,
        salesTotalMxn: Number(raw.salesAgg._sum.total ?? 0),
        recoveredSlots,
        collectedAmountMxn: Number(paidAmount.toFixed(2)),
      },
    };
  }

  async getKpis(tenantId: string, days = 30) {
    const safeDays = Math.min(Math.max(days, 1), 365);
    const to = new Date();
    const from = new Date(to.getTime() - safeDays * 24 * 60 * 60 * 1000);

    const [operational, aiExecutionsCount, usage] = await Promise.all([
      this.getOperationalReport(tenantId, from.toISOString(), to.toISOString()),
      this.repository.getAiExecutionsCount(tenantId, from, to),
      this.plansService.getTenantUsage(tenantId),
    ]);

    return {
      days: safeDays,
      isProAnalyticsEnabled: Boolean(usage.features.advanced_analytics),
      confirmationRate: operational.confirmations.confirmationRate,
      totalAppointments: operational.confirmations.totalAppointments,
      noShowCount: operational.confirmations.noShowCount,
      recoveredSlots: operational.summary.recoveredSlots,
      collectedAmountMxn: operational.payments.collectedAmountMxn,
      pendingBalanceMxn: operational.payments.pendingBalanceMxn,
      salesTotalMxn: operational.summary.salesTotalMxn,
      aiExecutionsCount,
    };
  }
}
