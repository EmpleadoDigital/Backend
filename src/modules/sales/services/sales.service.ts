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
