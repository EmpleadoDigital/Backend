import { ConflictException } from '@nestjs/common';
import {
  AppointmentPaymentStatus,
  AppointmentStatus,
  PaymentMethod,
  PaymentProvider,
  PaymentRecordStatus,
} from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomersRepository } from '../repositories/customers.repository.js';
import { CustomersService } from './customers.service.js';

describe('CustomersService', () => {
  let repo: {
    findManyPaginated: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    findByPhone: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    findTimelineData: ReturnType<typeof vi.fn>;
  };
  let service: CustomersService;

  beforeEach(() => {
    repo = {
      findManyPaginated: vi.fn(),
      findById: vi.fn(),
      findByPhone: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      findTimelineData: vi.fn(),
    };
    service = new CustomersService(repo as unknown as CustomersRepository);
  });

  it('normalizes phone E.164 and deduplicates uppercase tags on create', async () => {
    repo.findByPhone.mockResolvedValue(null);
    repo.create.mockImplementation(async (data) => ({
      id: 'cus_1',
      ...data,
      totalVisits: 0,
      lastVisitAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const created = await service.create('ten_1', {
      fullName: 'Maria Lopez',
      phone: '55 2233 4455',
      tags: ['frecuente', 'FRECUENTE', ' vip '],
    });

    expect(created.phone).toBe('+525522334455');
    expect(created.tags).toEqual(['FRECUENTE', 'VIP']);
  });

  it('throws ConflictException when phone already exists in tenant', async () => {
    repo.findByPhone.mockResolvedValue({ id: 'cus_existing' });

    await expect(
      service.create('ten_1', {
        fullName: 'Otro',
        phone: '+525522334455',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('aggregates unified timeline with totalSpent, pendingBalance and attendanceRate', async () => {
    repo.findTimelineData.mockResolvedValue({
      customer: {
        id: 'cus_1',
        tenantId: 'ten_1',
        fullName: 'Maria Lopez',
        phone: '+525522334455',
        email: null,
        tags: ['FRECUENTE'],
        notes: null,
        totalVisits: 1,
        lastVisitAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      appointments: [
        {
          id: 'app_1',
          startAt: new Date('2026-11-20T10:00:00Z'),
          endAt: new Date('2026-11-20T10:30:00Z'),
          status: AppointmentStatus.COMPLETED,
          paymentStatus: AppointmentPaymentStatus.PARTIAL,
          priceTotal: 300,
          amountPaid: 100,
          service: { id: 'srv_1', name: 'Corte' },
          resource: { id: 'res_1', name: 'Mateo' },
        },
      ],
      sales: [
        {
          id: 'sal_1',
          appointmentId: null,
          soldAt: new Date('2026-11-21T12:00:00Z'),
          paymentMethod: PaymentMethod.CASH,
          total: 250,
          items: [{ quantity: 1, lineTotal: 250, product: { id: 'prd_1', name: 'Pomada' } }],
        },
      ],
      payments: [
        {
          id: 'pay_1',
          provider: PaymentProvider.MANUAL,
          status: PaymentRecordStatus.PAID,
          amount: 100,
          currency: 'MXN',
          appointmentId: 'app_1',
          saleId: null,
          paidAt: new Date('2026-11-20T09:55:00Z'),
          createdAt: new Date('2026-11-20T09:55:00Z'),
        },
      ],
    });

    const timeline = await service.getTimeline('ten_1', 'cus_1');

    expect(timeline.summary.totalSpent).toBe(350);
    expect(timeline.summary.pendingBalance).toBe(200);
    expect(timeline.summary.attendanceRate).toBe(100);
    expect(timeline.timeline.map((t) => t.kind)).toEqual([
      'SALE',
      'APPOINTMENT',
      'PAYMENT',
    ]);
  });
});
