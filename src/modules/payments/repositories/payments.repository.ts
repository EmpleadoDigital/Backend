import { Injectable } from '@nestjs/common';
import {
  AppointmentPaymentStatus,
  AppointmentStatus,
  PaymentProvider,
  PaymentRecordStatus,
} from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

@Injectable()
export class PaymentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPendingAppointments(tenantId: string) {
    return this.prisma.appointment.findMany({
      where: {
        tenantId,
        status: { not: AppointmentStatus.CANCELLED },
        paymentStatus: {
          in: [
            AppointmentPaymentStatus.UNPAID,
            AppointmentPaymentStatus.PARTIAL,
          ],
        },
      },
      include: {
        customer: { select: { id: true, fullName: true, phone: true } },
        service: { select: { id: true, name: true } },
        resource: { select: { id: true, name: true } },
      },
      orderBy: { startAt: 'desc' },
      take: 100,
    });
  }

  async findRecentPayments(tenantId: string) {
    return this.prisma.paymentRecord.findMany({
      where: { tenantId },
      include: {
        customer: { select: { id: true, fullName: true, phone: true } },
        appointment: {
          select: { id: true, startAt: true, service: { select: { name: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async findAppointmentForPayment(tenantId: string, appointmentId: string) {
    return this.prisma.appointment.findFirst({
      where: { id: appointmentId, tenantId },
    });
  }

  async recordManualPayment(params: {
    tenantId: string;
    appointmentId: string;
    customerId: string;
    amount: number;
    currency: string;
    newAmountPaid: number;
    newPaymentStatus: AppointmentPaymentStatus;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.paymentRecord.create({
        data: {
          tenantId: params.tenantId,
          appointmentId: params.appointmentId,
          customerId: params.customerId,
          amount: params.amount,
          currency: params.currency,
          provider: PaymentProvider.MANUAL,
          status: PaymentRecordStatus.PAID,
          paidAt: new Date(),
        },
      });

      const appointment = await tx.appointment.update({
        where: { id: params.appointmentId },
        data: {
          amountPaid: params.newAmountPaid,
          paymentStatus: params.newPaymentStatus,
        },
      });

      return { payment, appointment };
    });
  }
}
