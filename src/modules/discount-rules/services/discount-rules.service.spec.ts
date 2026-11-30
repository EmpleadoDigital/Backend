import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DiscountScope, DiscountType } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { DiscountRulesService } from './discount-rules.service.js';

describe('DiscountRulesService', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const activeRule = {
    id: 'rule-1',
    tenantId: 'tenant-1',
    name: 'Buen Fin 20%',
    code: 'BF20',
    type: DiscountType.PERCENTAGE,
    value: 20,
    startsAt: new Date('2026-11-15T00:00:00Z'),
    endsAt: new Date('2026-12-15T23:59:59Z'),
    isActive: true,
    applicableScope: DiscountScope.ALL,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
  };

  const createService = () => {
    const discountRulesRepository = {
      findMany: vi.fn().mockResolvedValue([activeRule]),
      findActiveForNow: vi.fn().mockResolvedValue([activeRule]),
      findById: vi.fn().mockResolvedValue(activeRule),
      findByCode: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue(activeRule),
      update: vi.fn().mockResolvedValue(activeRule),
    };

    const service = new DiscountRulesService(discountRulesRepository as never);
    return { service, discountRulesRepository };
  };

  it('valida regla vigente y calcula montos PERCENTAGE y FIXED acotados al subtotal', async () => {
    const { service } = createService();

    const validated = await service.validateRuleForNow(
      'tenant-1',
      'rule-1',
      DiscountScope.PRODUCTS,
      now,
    );
    expect(validated.code).toBe('BF20');

    expect(
      service.calculateDiscountAmount(
        { type: DiscountType.PERCENTAGE, value: 20 },
        500,
      ),
    ).toBe(100);
    expect(
      service.calculateDiscountAmount(
        { type: DiscountType.FIXED, value: 300 },
        200,
      ),
    ).toBe(200);
  });

  it('rechaza reglas expiradas, futuras, desactivadas o con porcentaje fuera de rango', async () => {
    const { service, discountRulesRepository } = createService();

    discountRulesRepository.findById.mockResolvedValue({
      ...activeRule,
      isActive: false,
    });
    await expect(
      service.validateRuleForNow('tenant-1', 'rule-1', undefined, now),
    ).rejects.toThrow(BadRequestException);

    discountRulesRepository.findById.mockResolvedValue({
      ...activeRule,
      startsAt: new Date('2026-12-10T00:00:00Z'),
    });
    await expect(
      service.validateRuleForNow('tenant-1', 'rule-1', undefined, now),
    ).rejects.toThrow(BadRequestException);

    discountRulesRepository.findById.mockResolvedValue({
      ...activeRule,
      endsAt: new Date('2026-11-30T23:59:59Z'),
    });
    await expect(
      service.validateRuleForNow('tenant-1', 'rule-1', undefined, now),
    ).rejects.toThrow(BadRequestException);

    discountRulesRepository.findById.mockResolvedValue({
      ...activeRule,
      applicableScope: DiscountScope.SERVICES,
    });
    await expect(
      service.validateRuleForNow(
        'tenant-1',
        'rule-1',
        DiscountScope.PRODUCTS,
        now,
      ),
    ).rejects.toThrow(BadRequestException);

    discountRulesRepository.findById.mockResolvedValue(null);
    await expect(
      service.validateRuleForNow('tenant-1', 'missing', undefined, now),
    ).rejects.toThrow(NotFoundException);
  });

  it('valida consistencia de fechas y porcentaje (0, 100] al crear', async () => {
    const { service } = createService();

    await expect(
      service.create('tenant-1', {
        name: 'Fechas invalidas',
        type: DiscountType.PERCENTAGE,
        value: 10,
        startsAt: '2026-12-10T00:00:00Z',
        endsAt: '2026-12-01T00:00:00Z',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.create('tenant-1', {
        name: 'Porcentaje > 100',
        type: DiscountType.PERCENTAGE,
        value: 150,
        startsAt: '2026-12-01T00:00:00Z',
        endsAt: '2026-12-10T00:00:00Z',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
