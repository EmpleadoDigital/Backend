import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentPaymentStatus } from '@prisma/client';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import type { RegisterManualPaymentDto } from '../dto/payments.dto.js';
import { PaymentsRepository } from '../repositories/payments.repository.js';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly repository: PaymentsRepository,
    private readonly realtimeService: RealtimeService,
  ) {}

  async listPending(tenantId: string) {
    const rows = await this.repository.findPendingAppointments(tenantId);
    return rows.map((a) => ({
      appointmentId: a.id,
      customerId: a.customer.id,
      customerName: a.customer.fullName,
      customerPhone: a.customer.phone,
      serviceName: a.service.name,
      resourceName: a.resource.name,
      startAt: a.startAt,
      priceTotal: Number(a.priceTotal),
      amountPaid: Number(a.amountPaid),
      balanceDue: Math.max(0, Number(a.priceTotal) - Number(a.amountPaid)),
      paymentStatus: a.paymentStatus,
    }));
  }

  async listRecords(tenantId: string) {
    const rows = await this.repository.findRecentPayments(tenantId);
    return rows.map((p) => ({
      id: p.id,
      amount: Number(p.amount),
      currency: p.currency,
      provider: p.provider,
      status: p.status,
      paidAt: p.paidAt,
      createdAt: p.createdAt,
      customer: p.customer,
      appointment: p.appointment,
    }));
  }

  async registerManual(tenantId: string, dto: RegisterManualPaymentDto) {
    const appointment = await this.repository.findAppointmentForPayment(
      tenantId,
      dto.appointmentId,
    );
    if (!appointment) {
      throw new NotFoundException('Cita no encontrada');
    }

    const priceTotal = Number(appointment.priceTotal);
    const currentPaid = Number(appointment.amountPaid);
    const remaining = Math.max(0, priceTotal - currentPaid);

    if (remaining <= 0) {
      throw new BadRequestException('Esta cita ya esta liquidada');
    }

    const newAmountPaid = Math.min(priceTotal, currentPaid + dto.amount);
    const newPaymentStatus =
      newAmountPaid >= priceTotal
        ? AppointmentPaymentStatus.PAID
        : AppointmentPaymentStatus.PARTIAL;

    const result = await this.repository.recordManualPayment({
      tenantId,
      appointmentId: appointment.id,
      customerId: appointment.customerId,
      amount: dto.amount,
      currency: dto.currency?.trim() || 'MXN',
      newAmountPaid,
      newPaymentStatus,
    });

    this.realtimeService.emitToTenant(
      tenantId,
      REALTIME_EVENTS.PAYMENT_CAPTURED,
      {
        paymentId: result.payment.id,
        appointmentId: appointment.id,
        amount: dto.amount,
        paymentStatus: newPaymentStatus,
      },
    );

    return result;
  }
}
