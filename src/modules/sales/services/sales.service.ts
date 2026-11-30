import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DiscountScope } from '@prisma/client';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import { DiscountRulesService } from '../../discount-rules/services/discount-rules.service.js';
import type {
  CreateSaleDto,
  PaginatedSalesResponseDto,
  SaleQueryDto,
  SaleResponseDto,
  SalesSummaryQueryDto,
  SalesSummaryResponseDto,
  SalesSummaryTopProductDto,
} from '../dto/sales.dto.js';
import {
  SalesRepository,
  type SaleWithItems,
} from '../repositories/sales.repository.js';

@Injectable()
export class SalesService {
  constructor(
    private readonly salesRepository: SalesRepository,
    private readonly discountRulesService: DiscountRulesService,
    private readonly realtimeService: RealtimeService,
  ) {}

  async list(
    tenantId: string,
    query: SaleQueryDto,
  ): Promise<PaginatedSalesResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const { items, total } = await this.salesRepository.findMany(
      tenantId,
      query,
    );

    return {
      data: items.map((item) => this.mapSale(item)),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getById(tenantId: string, id: string): Promise<SaleResponseDto> {
    const sale = await this.salesRepository.findById(tenantId, id);
    if (!sale) {
      throw new NotFoundException('Venta no encontrada');
    }
    return this.mapSale(sale);
  }

  async getSummary(
    tenantId: string,
    query: SalesSummaryQueryDto,
  ): Promise<SalesSummaryResponseDto> {
    const from = new Date(query.from);
    const to = new Date(query.to);

    if (from > to) {
      throw new BadRequestException(
        'La fecha inicial (from) debe ser anterior o igual a la fecha final (to)',
      );
    }

    const raw = await this.salesRepository.getSummaryData(tenantId, from, to);

    let productsRevenue = 0;
    let totalCost = 0;
    const productStats = new Map<string, SalesSummaryTopProductDto>();

    for (const item of raw.saleItems) {
      const itemCost = item.unitCost * item.quantity;
      productsRevenue += item.lineTotal;
      totalCost += itemCost;

      const existing = productStats.get(item.productId) ?? {
        productId: item.productId,
        name: item.name,
        sku: item.sku,
        unitsSold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
      };

      existing.unitsSold += item.quantity;
      existing.revenue = Number((existing.revenue + item.lineTotal).toFixed(2));
      existing.cost = Number((existing.cost + itemCost).toFixed(2));
      existing.profit = Number((existing.revenue - existing.cost).toFixed(2));
      productStats.set(item.productId, existing);
    }

    const linkedServicesRevenue = Math.max(
      0,
      raw.salesSubtotal - productsRevenue,
    );
    const servicesRevenue = Number(
      (linkedServicesRevenue + raw.standaloneServicesRevenue).toFixed(2),
    );
    const roundedProductsRevenue = Number(productsRevenue.toFixed(2));
    const grossRevenue = Number(
      (raw.salesSubtotal + raw.standaloneServicesRevenue).toFixed(2),
    );
    const discountTotal = Number(raw.salesDiscountTotal.toFixed(2));
    const netRevenue = Number(
      (raw.salesTotal + raw.standaloneServicesRevenue).toFixed(2),
    );
    const roundedCost = Number(totalCost.toFixed(2));
    const grossProfit = Number((netRevenue - roundedCost).toFixed(2));
    const marginPercent =
      netRevenue > 0
        ? Number(((grossProfit / netRevenue) * 100).toFixed(2))
        : 0;

    const topProducts = Array.from(productStats.values())
      .sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold)
      .slice(0, 10);

    return {
      from,
      to,
      salesCount: raw.salesCount,
      grossRevenue,
      productsRevenue: roundedProductsRevenue,
      servicesRevenue,
      discountTotal,
      netRevenue,
      totalCost: roundedCost,
      grossProfit,
      marginPercent,
      byPaymentMethod: raw.paymentGroups.map((g) => ({
        paymentMethod: g.paymentMethod,
        count: g.count,
        total: Number(g.total.toFixed(2)),
      })),
      topProducts,
    };
  }

  async create(
    tenantId: string,
    dto: CreateSaleDto,
  ): Promise<SaleResponseDto> {
    const consolidatedItems = this.consolidateItems(dto.items ?? []);
    if (consolidatedItems.length === 0 && !dto.appointmentId) {
      throw new BadRequestException(
        'La venta debe incluir al menos un producto o una cita vinculada',
      );
    }

    let validatedRule: {
      id: string;
      type: 'PERCENTAGE' | 'FIXED';
      value: number;
      applicableScope: DiscountScope;
    } | null = null;

    if (dto.discountRuleId) {
      const scope =
        consolidatedItems.length > 0 && !dto.appointmentId
          ? DiscountScope.PRODUCTS
          : consolidatedItems.length === 0 && dto.appointmentId
            ? DiscountScope.SERVICES
            : DiscountScope.ALL;

      validatedRule = await this.discountRulesService.validateRuleForNow(
        tenantId,
        dto.discountRuleId,
        scope,
      );
    }

    const { sale, lowStockProducts } =
      await this.salesRepository.createSaleTransaction({
        tenantId,
        customerId: dto.customerId,
        appointmentId: dto.appointmentId,
        paymentMethod: dto.paymentMethod,
        items: consolidatedItems,
        discountRule: validatedRule,
        calculateDiscount: (rule, baseAmount) =>
          this.discountRulesService.calculateDiscountAmount(rule, baseAmount),
      });

    for (const alert of lowStockProducts) {
      this.realtimeService.emitToTenant(
        tenantId,
        REALTIME_EVENTS.INVENTORY_LOW_STOCK,
        alert,
      );
    }

    return this.mapSale(sale);
  }

  private consolidateItems(
    items: Array<{ productId: string; quantity: number }>,
  ): Array<{ productId: string; quantity: number }> {
    const quantities = new Map<string, number>();
    for (const item of items) {
      quantities.set(
        item.productId,
        (quantities.get(item.productId) ?? 0) + item.quantity,
      );
    }
    return Array.from(quantities.entries()).map(([productId, quantity]) => ({
      productId,
      quantity,
    }));
  }

  private mapSale(sale: SaleWithItems): SaleResponseDto {
    return {
      id: sale.id,
      tenantId: sale.tenantId,
      customerId: sale.customerId,
      appointmentId: sale.appointmentId,
      discountRuleId: sale.discountRuleId,
      subtotal: Number(sale.subtotal),
      discountTotal: Number(sale.discountTotal),
      total: Number(sale.total),
      profitMargin: Number(sale.profitMargin),
      paymentMethod: sale.paymentMethod,
      soldAt: sale.soldAt,
      createdAt: sale.createdAt,
      items: sale.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        productName: item.product?.name,
        productSku: item.product?.sku,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        unitCost: Number(item.unitCost),
        lineTotal: Number(item.lineTotal),
      })),
    };
  }
}
