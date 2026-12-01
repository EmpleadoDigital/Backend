import { UnauthorizedException } from '@nestjs/common';
import { AppointmentPaymentStatus, PaymentRecordStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../../../core/config/app-config.service.js';
import type { RealtimeService } from '../../../core/realtime/realtime.service.js';
import type { PaymentsRepository } from '../repositories/payments.repository.js';
import type { PayPalSandboxService } from './paypal-sandbox.service.js';
import { PaymentsService } from './payments.service.js';

describe('PaymentsService (BE-32)', () => {
  let service: PaymentsService;
  let repository: {
    findAppointmentForPayment: ReturnType<typeof vi.fn>;
    createPayPalPendingRecord: ReturnType<typeof vi.fn>;
    findByIdPublic: ReturnType<typeof vi.fn>;
    findByPaypalOrderId: ReturnType<typeof vi.fn>;
    markPayPalCapturedTransaction: ReturnType<typeof vi.fn>;
  };
  let realtimeService: { emitToTenant: ReturnType<typeof vi.fn> };
  let paypalSandbox: {
    createOrder: ReturnType<typeof vi.fn>;
    captureOrder: ReturnType<typeof vi.fn>;
    verifyWebhookSignature: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    repository = {
      findAppointmentForPayment: vi.fn(),
      createPayPalPendingRecord: vi.fn(),
      findByIdPublic: vi.fn(),
      findByPaypalOrderId: vi.fn(),
      markPayPalCapturedTransaction: vi.fn(),
    };
    realtimeService = {
      emitToTenant: vi.fn(),
    };
    paypalSandbox = {
      createOrder: vi.fn(),
      captureOrder: vi.fn(),
      verifyWebhookSignature: vi.fn(),
    };

    service = new PaymentsService(
      repository as unknown as PaymentsRepository,
      realtimeService as unknown as RealtimeService,
      paypalSandbox as unknown as PayPalSandboxService,
      { frontendUrl: 'http://localhost:5173' } as AppConfigService,
    );
  });

  it('creates a PayPal order for remaining balance and stores PaymentRecord', async () => {
    repository.findAppointmentForPayment.mockResolvedValue({
      id: 'appt-1',
      customerId: 'cust-1',
      priceTotal: 500,
      amountPaid: 150,
      service: { id: 'svc-1', name: 'Corte y Barba' },
      customer: { id: 'cust-1', fullName: 'Juan', phone: '+525512345678' },
    });
    paypalSandbox.createOrder.mockResolvedValue({
      orderId: 'PP-ORDER-1',
      status: 'CREATED',
      approvalUrl: 'https://www.sandbox.paypal.com/checkoutnow?token=PP-ORDER-1',
    });
    repository.createPayPalPendingRecord.mockImplementation(async (p) => p);

    const res = await service.createPayPalOrder('tenant-1', {
      appointmentId: 'appt-1',
    });

    expect(paypalSandbox.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 350,
        currency: 'MXN',
      }),
    );
    expect(res.paypalOrderId).toBe('PP-ORDER-1');
    expect(res.amount).toBe(350);
    expect(res.publicUrl).toContain('/pay/pay_');
  });

  it('captures PayPal order and emits payment:captured socket event', async () => {
    repository.findByPaypalOrderId.mockResolvedValue({
      id: 'pay_1',
      tenantId: 'tenant-1',
      appointmentId: 'appt-1',
      paypalOrderId: 'PP-ORDER-1',
      status: PaymentRecordStatus.PENDING,
    });
    paypalSandbox.captureOrder.mockResolvedValue({
      orderId: 'PP-ORDER-1',
      captureId: 'CAP-1',
      status: 'COMPLETED',
      amount: 350,
      currency: 'MXN',
    });
    repository.markPayPalCapturedTransaction.mockResolvedValue({
      alreadyPaid: false,
      payment: {
        id: 'pay_1',
        amount: 350,
        paypalOrderId: 'PP-ORDER-1',
        paypalCaptureId: 'CAP-1',
        status: PaymentRecordStatus.PAID,
        paidAt: new Date('2026-12-01T20:00:00Z'),
      },
      appointment: {
        id: 'appt-1',
        paymentStatus: AppointmentPaymentStatus.PAID,
      },
    });

    const res = await service.capturePayPalOrder('PP-ORDER-1');

    expect(res.status).toBe(PaymentRecordStatus.PAID);
    expect(res.paypalCaptureId).toBe('CAP-1');
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'tenant-1',
      'payment:captured',
      expect.objectContaining({
        paymentId: 'pay_1',
        paypalCaptureId: 'CAP-1',
      }),
    );
  });

  it('rejects invalid PayPal webhook signature with 401 and processes PAYMENT.CAPTURE.COMPLETED idempotently', async () => {
    paypalSandbox.verifyWebhookSignature.mockResolvedValueOnce(false);
    await expect(
      service.handlePayPalWebhook({}, { event_type: 'PAYMENT.CAPTURE.COMPLETED' }),
    ).rejects.toThrow(UnauthorizedException);

    paypalSandbox.verifyWebhookSignature.mockResolvedValueOnce(true);
    repository.findByPaypalOrderId.mockResolvedValue({
      id: 'pay_1',
      tenantId: 'tenant-1',
      appointmentId: 'appt-1',
    });
    repository.markPayPalCapturedTransaction.mockResolvedValue({
      alreadyPaid: true,
      payment: { id: 'pay_1', amount: 350 },
      appointment: { paymentStatus: AppointmentPaymentStatus.PAID },
    });

    const ok = await service.handlePayPalWebhook(
      { 'paypal-transmission-id': 'tx-1' },
      {
        event_type: 'PAYMENT.CAPTURE.COMPLETED',
        resource: {
          id: 'CAP-1',
          supplementary_data: { related_ids: { order_id: 'PP-ORDER-1' } },
        },
      },
    );

    expect(ok).toEqual({
      received: true,
      handled: true,
      paymentId: 'pay_1',
      alreadyPaid: true,
    });
    expect(realtimeService.emitToTenant).not.toHaveBeenCalled();
  });
});
