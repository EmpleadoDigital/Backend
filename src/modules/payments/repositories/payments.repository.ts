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
      include: {
        service: { select: { id: true, name: true } },
        customer: { select: { id: true, fullName: true, phone: true } },
      },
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

  async createPayPalPendingRecord(params: {
    id: string;
    tenantId: string;
    appointmentId: string;
    customerId: string;
    amount: number;
    currency: string;
    paypalOrderId: string;
    approvalUrl: string;
  }) {
    return this.prisma.paymentRecord.create({
      data: {
        id: params.id,
        tenantId: params.tenantId,
        appointmentId: params.appointmentId,
        customerId: params.customerId,
        amount: params.amount,
        currency: params.currency,
        provider: PaymentProvider.PAYPAL_SANDBOX,
        paypalOrderId: params.paypalOrderId,
        approvalUrl: params.approvalUrl,
        status: PaymentRecordStatus.PENDING,
      },
    });
  }

  async findByIdPublic(paymentId: string) {
    return this.prisma.paymentRecord.findUnique({
      where: { id: paymentId },
      select: {
        id: true,
        amount: true,
        currency: true,
        provider: true,
        paypalOrderId: true,
        approvalUrl: true,
        status: true,
        paidAt: true,
        createdAt: true,
        tenant: {
          select: {
            id: true,
            name: true,
            businessType: true,
            logoUrl: true,
          },
        },
        customer: {
          select: {
            fullName: true,
          },
        },
        appointment: {
          select: {
            id: true,
            startAt: true,
            endAt: true,
            priceTotal: true,
            amountPaid: true,
            paymentStatus: true,
            service: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });
  }

  async findByPaypalOrderId(paypalOrderId: string) {
    return this.prisma.paymentRecord.findUnique({
      where: { paypalOrderId },
      include: {
        appointment: true,
      },
    });
  }

  async findLatestPendingByAppointment(tenantId: string, appointmentId: string) {
    return this.prisma.paymentRecord.findFirst({
      where: {
        tenantId,
        appointmentId,
        status: PaymentRecordStatus.PENDING,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findByIdForTenant(tenantId: string, paymentId: string) {
    return this.prisma.paymentRecord.findFirst({
      where: { id: paymentId, tenantId },
      include: {
        customer: { select: { id: true, fullName: true, phone: true } },
        appointment: {
          include: {
            service: { select: { id: true, name: true } },
          },
        },
      },
    });
  }

  async findTenantForReminder(tenantId: string) {
    return this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        name: true,
        bankClabeEnc: true,
      },
    });
  }

  async createPendingRecord(params: {
    id: string;
    tenantId: string;
    appointmentId: string;
    customerId: string;
    amount: number;
    currency: string;
    provider: PaymentProvider;
  }) {
    return this.prisma.paymentRecord.create({
      data: {
        id: params.id,
        tenantId: params.tenantId,
        appointmentId: params.appointmentId,
        customerId: params.customerId,
        amount: params.amount,
        currency: params.currency,
        provider: params.provider,
        status: PaymentRecordStatus.PENDING,
      },
    });
  }

  async markPayPalCapturedTransaction(params: {
    paymentId: string;
    paypalCaptureId: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.paymentRecord.findUnique({
        where: { id: params.paymentId },
        include: { appointment: true },
      });

      if (!existing) {
        return null;
      }

      if (existing.status === PaymentRecordStatus.PAID) {
        return {
          alreadyPaid: true,
          payment: existing,
          appointment: existing.appointment,
        };
      }

      const paidAt = new Date();
      const payment = await tx.paymentRecord.update({
        where: { id: existing.id },
        data: {
          status: PaymentRecordStatus.PAID,
          paypalCaptureId: params.paypalCaptureId,
          paidAt,
        },
      });

      let updatedAppointment = existing.appointment;
      if (existing.appointmentId && existing.appointment) {
        const priceTotal = Number(existing.appointment.priceTotal);
        const currentPaid = Number(existing.appointment.amountPaid);
        const newAmountPaid = Math.min(
          priceTotal,
          currentPaid + Number(existing.amount),
        );
        const newPaymentStatus =
          newAmountPaid >= priceTotal
            ? AppointmentPaymentStatus.PAID
            : AppointmentPaymentStatus.PARTIAL;

        updatedAppointment = await tx.appointment.update({
          where: { id: existing.appointmentId },
          data: {
            amountPaid: newAmountPaid,
            paymentStatus: newPaymentStatus,
          },
        });
      }

      return {
        alreadyPaid: false,
        payment,
        appointment: updatedAppointment,
      };
    });
  }
}
