import { BadRequestException } from '@nestjs/common';
import { DiscountScope, DiscountType, PaymentMethod } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { SalesService } from './sales.service.js';

describe('SalesService', () => {
  const createdSale = {
    id: 'sale-1',
    tenantId: 'tenant-1',
    customerId: 'cust-1',
    appointmentId: null,
    discountRuleId: 'rule-1',
    subtotal: 500,
    discountTotal: 50,
    total: 450,
    profitMargin: 250,
    paymentMethod: PaymentMethod.CASH,
    soldAt: new Date('2026-12-01T18:00:00Z'),
    createdAt: new Date('2026-12-01T18:00:00Z'),
    items: [
      {
        id: 'si-1',
        saleId: 'sale-1',
        productId: 'prod-1',
        quantity: 2,
        unitPrice: 250,
        unitCost: 100,
        lineTotal: 500,
        product: { id: 'prod-1', name: 'Pomada Mate', sku: 'POM-001' },
      },
    ],
  };

  const createService = () => {
    const salesRepository = {
      findMany: vi.fn().mockResolvedValue({ items: [createdSale], total: 1 }),
      findById: vi.fn().mockResolvedValue(createdSale),
      createSaleTransaction: vi.fn().mockResolvedValue({
        sale: createdSale,
        lowStockProducts: [
          {
            productId: 'prod-1',
            name: 'Pomada Mate',
            sku: 'POM-001',
            stock: 2,
            minStock: 3,
          },
        ],
      }),
      getSummaryData: vi.fn().mockResolvedValue({
        salesCount: 0,
        salesSubtotal: 0,
        salesDiscountTotal: 0,
        salesTotal: 0,
        standaloneServicesRevenue: 0,
        paymentGroups: [],
        saleItems: [],
      }),
    };

    const discountRulesService = {
      validateRuleForNow: vi.fn().mockResolvedValue({
        id: 'rule-1',
        type: DiscountType.PERCENTAGE,
        value: 10,
        applicableScope: DiscountScope.ALL,
      }),
      calculateDiscountAmount: vi
        .fn()
        .mockImplementation((rule, base) =>
          rule.type === DiscountType.PERCENTAGE
            ? Number(((base * rule.value) / 100).toFixed(2))
            : rule.value,
        ),
    };

    const realtimeService = {
      emitToTenant: vi.fn(),
    };

    const service = new SalesService(
      salesRepository as never,
      discountRulesService as never,
      realtimeService as never,
    );

    return { service, salesRepository, discountRulesService, realtimeService };
  };

  it('consolida items, valida regla de descuento y emite inventory:low_stock al confirmar venta', async () => {
    const { service, salesRepository, discountRulesService, realtimeService } =
      createService();

    const result = await service.create('tenant-1', {
      customerId: 'cust-1',
      discountRuleId: 'rule-1',
      paymentMethod: PaymentMethod.CASH,
      items: [
        { productId: 'prod-1', quantity: 1 },
        { productId: 'prod-1', quantity: 1 },
      ],
    });

    expect(discountRulesService.validateRuleForNow).toHaveBeenCalledWith(
      'tenant-1',
      'rule-1',
      DiscountScope.PRODUCTS,
    );
    expect(salesRepository.createSaleTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        items: [{ productId: 'prod-1', quantity: 2 }],
      }),
    );
    expect(result.total).toBe(450);
    expect(result.profitMargin).toBe(250);
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'tenant-1',
      'inventory:low_stock',
      expect.objectContaining({ productId: 'prod-1', stock: 2 }),
    );
  });

  it('rechaza ventas vacias y propaga BadRequestException cuando hay stock insuficiente', async () => {
    const { service, salesRepository } = createService();

    await expect(
      service.create('tenant-1', {
        paymentMethod: PaymentMethod.CASH,
        items: [],
      }),
    ).rejects.toThrow(BadRequestException);

    salesRepository.createSaleTransaction.mockRejectedValue(
      new BadRequestException('Stock insuficiente'),
    );

    await expect(
      service.create('tenant-1', {
        paymentMethod: PaymentMethod.TRANSFER,
        items: [{ productId: 'prod-1', quantity: 50 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('calcula resumen de ingresos, costos, utilidad y top productos sin NaN en periodos vacios', async () => {
    const { service, salesRepository } = createService();

    const emptySummary = await service.getSummary('tenant-1', {
      from: '2026-12-01T00:00:00Z',
      to: '2026-12-31T23:59:59Z',
    });
    expect(emptySummary).toMatchObject({
      salesCount: 0,
      grossRevenue: 0,
      productsRevenue: 0,
      servicesRevenue: 0,
      discountTotal: 0,
      netRevenue: 0,
      totalCost: 0,
      grossProfit: 0,
      marginPercent: 0,
      byPaymentMethod: [],
      topProducts: [],
    });

    salesRepository.getSummaryData.mockResolvedValue({
      salesCount: 2,
      salesSubtotal: 750,
      salesDiscountTotal: 50,
      salesTotal: 700,
      standaloneServicesRevenue: 300,
      paymentGroups: [
        { paymentMethod: PaymentMethod.CASH, count: 1, total: 450 },
        { paymentMethod: PaymentMethod.TRANSFER, count: 1, total: 250 },
      ],
      saleItems: [
        {
          productId: 'prod-1',
          name: 'Pomada Mate',
          sku: 'POM-001',
          quantity: 2,
          unitCost: 100,
          lineTotal: 500,
        },
      ],
    });

    const summary = await service.getSummary('tenant-1', {
      from: '2026-12-01T00:00:00Z',
      to: '2026-12-31T23:59:59Z',
    });

    expect(summary.productsRevenue).toBe(500);
    expect(summary.servicesRevenue).toBe(550); // 250 vinculados + 300 citas sueltas
    expect(summary.netRevenue).toBe(1000);
    expect(summary.totalCost).toBe(200);
    expect(summary.grossProfit).toBe(800);
    expect(summary.marginPercent).toBe(80);
    expect(summary.byPaymentMethod).toHaveLength(2);
    expect(summary.topProducts[0]).toMatchObject({
      productId: 'prod-1',
      unitsSold: 2,
      profit: 300,
    });
  });
});
