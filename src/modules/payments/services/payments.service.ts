import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AppointmentPaymentStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AppConfigService } from '../../../core/config/app-config.service.js';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import type {
  CreatePayPalOrderDto,
  RegisterManualPaymentDto,
} from '../dto/payments.dto.js';
import { PaymentsRepository } from '../repositories/payments.repository.js';
import { PayPalSandboxService } from './paypal-sandbox.service.js';

export type SubscriptionWebhookHandler = (
  event: Record<string, unknown>,
) => Promise<{ handled: boolean; action?: string }>;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private subscriptionWebhookHandler?: SubscriptionWebhookHandler;

  constructor(
    private readonly repository: PaymentsRepository,
    private readonly realtimeService: RealtimeService,
    private readonly paypalSandbox: PayPalSandboxService,
    private readonly appConfig: AppConfigService,
  ) {}

  registerSubscriptionWebhookHandler(handler: SubscriptionWebhookHandler): void {
    this.subscriptionWebhookHandler = handler;
  }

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
      paypalOrderId: p.paypalOrderId,
      approvalUrl: p.approvalUrl,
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

  async createPayPalOrder(tenantId: string, dto: CreatePayPalOrderDto) {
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

    const amountToCharge = dto.amount ? Math.min(dto.amount, remaining) : remaining;
    if (amountToCharge <= 0) {
      throw new BadRequestException('El monto a cobrar debe ser mayor a cero');
    }

    const currency = (dto.currency?.trim() || 'MXN').toUpperCase();
    const paymentId = `pay_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    const frontendBase = this.appConfig.frontendUrl.replace(/\/+$/, '');

    const returnUrl =
      dto.returnUrl?.trim() || `${frontendBase}/pay/${paymentId}?status=approved`;
    const cancelUrl =
      dto.cancelUrl?.trim() || `${frontendBase}/pay/${paymentId}?status=cancelled`;

    const order = await this.paypalSandbox.createOrder({
      amount: amountToCharge,
      currency,
      description: `${appointment.service.name} - Cita ${appointment.id}`,
      referenceId: paymentId,
      returnUrl,
      cancelUrl,
    });

    const record = await this.repository.createPayPalPendingRecord({
      id: paymentId,
      tenantId,
      appointmentId: appointment.id,
      customerId: appointment.customerId,
      amount: amountToCharge,
      currency,
      paypalOrderId: order.orderId,
      approvalUrl: order.approvalUrl,
    });

    return {
      paymentId: record.id,
      paypalOrderId: record.paypalOrderId,
      approvalUrl: record.approvalUrl,
      publicUrl: `${frontendBase}/pay/${record.id}`,
      amount: Number(record.amount),
      currency: record.currency,
      status: record.status,
    };
  }

  async getPublicPaymentSummary(paymentId: string) {
    const record = await this.repository.findByIdPublic(paymentId);
    if (!record) {
      throw new NotFoundException('Cobro no encontrado');
    }

    return {
      paymentId: record.id,
      amount: Number(record.amount),
      currency: record.currency,
      provider: record.provider,
      paypalOrderId: record.paypalOrderId,
      approvalUrl: record.approvalUrl,
      status: record.status,
      paidAt: record.paidAt,
      createdAt: record.createdAt,
      business: {
        name: record.tenant.name,
        businessType: record.tenant.businessType,
        logoUrl: record.tenant.logoUrl,
      },
      customerName: record.customer?.fullName ?? null,
      appointment: record.appointment
        ? {
            id: record.appointment.id,
            startAt: record.appointment.startAt,
            endAt: record.appointment.endAt,
            serviceName: record.appointment.service.name,
            priceTotal: Number(record.appointment.priceTotal),
            amountPaid: Number(record.appointment.amountPaid),
            paymentStatus: record.appointment.paymentStatus,
          }
        : null,
    };
  }

  async capturePayPalOrder(paypalOrderId: string) {
    const normalizedId = paypalOrderId.trim();
    const record = await this.repository.findByPaypalOrderId(normalizedId);
    if (!record) {
      throw new NotFoundException(
        `No existe registro de pago para paypalOrderId '${normalizedId}'`,
      );
    }

    if (record.status === 'PAID') {
      return {
        alreadyPaid: true,
        paymentId: record.id,
        paypalOrderId: record.paypalOrderId,
        paypalCaptureId: record.paypalCaptureId,
        status: record.status,
        paidAt: record.paidAt,
      };
    }

    const capture = await this.paypalSandbox.captureOrder(normalizedId);
    const txResult = await this.repository.markPayPalCapturedTransaction({
      paymentId: record.id,
      paypalCaptureId: capture.captureId,
    });

    if (!txResult) {
      throw new NotFoundException('Registro de pago no encontrado');
    }

    if (!txResult.alreadyPaid) {
      this.realtimeService.emitToTenant(
        record.tenantId,
        REALTIME_EVENTS.PAYMENT_CAPTURED,
        {
          paymentId: txResult.payment.id,
          appointmentId: record.appointmentId,
          amount: Number(txResult.payment.amount),
          provider: 'PAYPAL_SANDBOX',
          paypalOrderId: normalizedId,
          paypalCaptureId: capture.captureId,
          paymentStatus: txResult.appointment?.paymentStatus ?? 'PAID',
        },
      );
    }

    return {
      alreadyPaid: txResult.alreadyPaid,
      paymentId: txResult.payment.id,
      paypalOrderId: txResult.payment.paypalOrderId,
      paypalCaptureId: txResult.payment.paypalCaptureId,
      status: txResult.payment.status,
      paidAt: txResult.payment.paidAt,
      appointmentPaymentStatus: txResult.appointment?.paymentStatus ?? null,
    };
  }

  async handlePayPalWebhook(
    headers: Record<string, string | string[] | undefined>,
    webhookEvent: Record<string, unknown>,
  ) {
    const valid = await this.paypalSandbox.verifyWebhookSignature({
      headers,
      webhookEvent,
    });

    if (!valid) {
      throw new UnauthorizedException(
        'Firma criptografica de webhook PayPal invalida',
      );
    }

    const eventType =
      typeof webhookEvent.event_type === 'string'
        ? webhookEvent.event_type
        : '';

    if (eventType === 'PAYMENT.CAPTURE.COMPLETED') {
      const resource = (webhookEvent.resource ?? {}) as Record<string, unknown>;
      const supplementary = (resource.supplementary_data ?? {}) as Record<
        string,
        unknown
      >;
      const relatedIds = (supplementary.related_ids ?? {}) as Record<
        string,
        unknown
      >;
      const paypalOrderId =
        typeof relatedIds.order_id === 'string'
          ? relatedIds.order_id
          : undefined;
      const paypalCaptureId =
        typeof resource.id === 'string' ? resource.id : `cap_${randomUUID()}`;

      if (!paypalOrderId) {
        return { received: true, handled: false, reason: 'missing_order_id' };
      }

      const record = await this.repository.findByPaypalOrderId(paypalOrderId);
      if (!record) {
        this.logger.warn(
          `Webhook PayPal PAYMENT.CAPTURE.COMPLETED ignorado: orden ${paypalOrderId} no registrada`,
        );
        return { received: true, handled: false, reason: 'order_not_found' };
      }

      const txResult = await this.repository.markPayPalCapturedTransaction({
        paymentId: record.id,
        paypalCaptureId,
      });

      if (txResult && !txResult.alreadyPaid) {
        this.realtimeService.emitToTenant(
          record.tenantId,
          REALTIME_EVENTS.PAYMENT_CAPTURED,
          {
            paymentId: txResult.payment.id,
            appointmentId: record.appointmentId,
            amount: Number(txResult.payment.amount),
            provider: 'PAYPAL_SANDBOX',
            paypalOrderId,
            paypalCaptureId,
            paymentStatus: txResult.appointment?.paymentStatus ?? 'PAID',
          },
        );
      }

      return {
        received: true,
        handled: true,
        paymentId: record.id,
        alreadyPaid: txResult?.alreadyPaid ?? false,
      };
    }

    if (
      this.subscriptionWebhookHandler &&
      (eventType.startsWith('BILLING.SUBSCRIPTION.') ||
        eventType === 'PAYMENT.SALE.COMPLETED')
    ) {
      const subRes = await this.subscriptionWebhookHandler(webhookEvent);
      return { received: true, ...subRes };
    }

    return { received: true, handled: false, eventType };
  }
}
