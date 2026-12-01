import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { AppointmentPaymentStatus, PaymentRecordStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../../../core/config/app-config.service.js';
import type { RealtimeService } from '../../../core/realtime/realtime.service.js';
import type { EncryptionService } from '../../../core/security/encryption.service.js';
import type { MetaCloudApiService } from '../../whatsapp/services/meta-cloud-api.service.js';
import type { PaymentsRepository } from '../repositories/payments.repository.js';
import type { PayPalSandboxService } from './paypal-sandbox.service.js';
import { PaymentsService } from './payments.service.js';

describe('PaymentsService (BE-32 & BE-33)', () => {
  let service: PaymentsService;
  let repository: {
    findAppointmentForPayment: ReturnType<typeof vi.fn>;
    createPayPalPendingRecord: ReturnType<typeof vi.fn>;
    findByIdPublic: ReturnType<typeof vi.fn>;
    findByPaypalOrderId: ReturnType<typeof vi.fn>;
    markPayPalCapturedTransaction: ReturnType<typeof vi.fn>;
    findByIdForTenant: ReturnType<typeof vi.fn>;
    findLatestPendingByAppointment: ReturnType<typeof vi.fn>;
    findTenantForReminder: ReturnType<typeof vi.fn>;
    createPendingRecord: ReturnType<typeof vi.fn>;
  };
  let realtimeService: { emitToTenant: ReturnType<typeof vi.fn> };
  let paypalSandbox: {
    isConfigured: ReturnType<typeof vi.fn>;
    createOrder: ReturnType<typeof vi.fn>;
    captureOrder: ReturnType<typeof vi.fn>;
    verifyWebhookSignature: ReturnType<typeof vi.fn>;
  };
  let encryptionService: { decrypt: ReturnType<typeof vi.fn> };
  let metaCloudApi: { sendTemplate: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    repository = {
      findAppointmentForPayment: vi.fn(),
      createPayPalPendingRecord: vi.fn(),
      findByIdPublic: vi.fn(),
      findByPaypalOrderId: vi.fn(),
      markPayPalCapturedTransaction: vi.fn(),
      findByIdForTenant: vi.fn(),
      findLatestPendingByAppointment: vi.fn(),
      findTenantForReminder: vi.fn(),
      createPendingRecord: vi.fn(),
    };
    realtimeService = {
      emitToTenant: vi.fn(),
    };
    paypalSandbox = {
      isConfigured: vi.fn(() => true),
      createOrder: vi.fn(),
      captureOrder: vi.fn(),
      verifyWebhookSignature: vi.fn(),
    };
    encryptionService = {
      decrypt: vi.fn(() => '012180001234567897'),
    };
    metaCloudApi = {
      sendTemplate: vi.fn(async () => ({
        messageLogId: 'msg-1',
        metaMessageId: 'wamid.123',
        deliveryStatus: 'SENT',
      })),
    };

    service = new PaymentsService(
      repository as unknown as PaymentsRepository,
      realtimeService as unknown as RealtimeService,
      paypalSandbox as unknown as PayPalSandboxService,
      { frontendUrl: 'http://localhost:5173' } as AppConfigService,
      encryptionService as unknown as EncryptionService,
      metaCloudApi as unknown as MetaCloudApiService,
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

  it('sends WhatsApp payment reminder creating PayPal order and decrypting CLABE when requested', async () => {
    const appointment = {
      id: 'appt-1',
      customerId: 'cust-1',
      priceTotal: 400,
      amountPaid: 100,
      service: { id: 'svc-1', name: 'Corte VIP' },
      customer: { id: 'cust-1', fullName: 'Ana', phone: '+525511223344' },
    };
    const createdPayment = {
      id: 'pay_created_1',
      appointmentId: 'appt-1',
      customerId: 'cust-1',
      amount: 300,
      currency: 'MXN',
      paypalOrderId: 'PP-ORD-REM',
      approvalUrl: 'https://www.sandbox.paypal.com/checkoutnow?token=PP-ORD-REM',
      status: PaymentRecordStatus.PENDING,
      customer: appointment.customer,
      appointment,
    };

    repository.findByIdForTenant
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(createdPayment);
    repository.findAppointmentForPayment.mockResolvedValue(appointment);
    repository.findLatestPendingByAppointment.mockResolvedValue(null);
    paypalSandbox.createOrder.mockResolvedValue({
      orderId: 'PP-ORD-REM',
      status: 'CREATED',
      approvalUrl: createdPayment.approvalUrl,
    });
    repository.createPayPalPendingRecord.mockResolvedValue({ id: 'pay_created_1' });
    repository.findTenantForReminder.mockResolvedValue({
      id: 'tenant-1',
      name: 'Barberia Central',
      bankClabeEnc: 'enc:clabe',
    });

    const res = await service.sendPaymentReminder('tenant-1', 'appt-1', {
      includePayPalLink: true,
      includeBankClabe: true,
    });

    expect(encryptionService.decrypt).toHaveBeenCalledWith('enc:clabe');
    expect(metaCloudApi.sendTemplate).toHaveBeenCalledWith(
      'tenant-1',
      expect.objectContaining({
        to: '+525511223344',
        templateName: 'recordatorio_pago',
        bodyParameters: [
          'Ana',
          '300.00 MXN',
          'Corte VIP',
          expect.stringContaining('012180001234567897'),
        ],
      }),
      { requiredFeature: 'payment_reminders' },
    );
    expect(res.clabeIncluded).toBe(true);
    expect(res.metaMessageId).toBe('wamid.123');
  });

  it('rejects payment reminder when PaymentRecord is already PAID', async () => {
    repository.findByIdForTenant.mockResolvedValue({
      id: 'pay_done',
      status: PaymentRecordStatus.PAID,
    });

    await expect(
      service.sendPaymentReminder('tenant-1', 'pay_done', {}),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns public PayPal client config for inline card checkout', () => {
    const cfg = service.getPayPalClientConfig();
    expect(cfg).toEqual({
      configured: true,
      clientId: null,
      mode: undefined,
      currency: 'MXN',
    });
  });
});
