import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AppointmentStatus,
  DiscountScope,
  DiscountType,
  type PaymentMethod,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import type { SaleQueryDto } from '../dto/sales.dto.js';

const SALE_INCLUDE = {
  items: {
    include: {
      product: {
        select: { id: true, name: true, sku: true },
      },
    },
  },
} satisfies Prisma.SaleInclude;

export type SaleWithItems = Prisma.SaleGetPayload<{
  include: typeof SALE_INCLUDE;
}>;

export interface LowStockAlertItem {
  productId: string;
  name: string;
  sku: string | null;
  stock: number;
  minStock: number;
}

@Injectable()
export class SalesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findMany(
    tenantId: string,
    query: SaleQueryDto,
  ): Promise<{ items: SaleWithItems[]; total: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;

    const where: Prisma.SaleWhereInput = {
      tenantId,
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
      ...(query.from || query.to
        ? {
            soldAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.sale.findMany({
        where,
        include: SALE_INCLUDE,
        orderBy: { soldAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.sale.count({ where }),
    ]);

    return { items, total };
  }

  async findById(tenantId: string, id: string): Promise<SaleWithItems | null> {
    return this.prisma.sale.findFirst({
      where: { id, tenantId },
      include: SALE_INCLUDE,
    });
  }

  async createSaleTransaction(params: {
    tenantId: string;
    customerId?: string;
    appointmentId?: string;
    paymentMethod: PaymentMethod;
    items: Array<{ productId: string; quantity: number }>;
    discountRule?: {
      id: string;
      type: DiscountType;
      value: number;
      applicableScope: DiscountScope;
    } | null;
    calculateDiscount: (
      rule: { type: DiscountType; value: number },
      baseAmount: number,
    ) => number;
  }): Promise<{ sale: SaleWithItems; lowStockProducts: LowStockAlertItem[] }> {
    return this.prisma.$transaction(async (tx) => {
      if (params.customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: params.customerId, tenantId: params.tenantId },
          select: { id: true },
        });
        if (!customer) {
          throw new NotFoundException('Cliente no encontrado');
        }
      }

      let serviceAmount = 0;
      if (params.appointmentId) {
        const appointment = await tx.appointment.findFirst({
          where: { id: params.appointmentId, tenantId: params.tenantId },
          select: { id: true, priceTotal: true },
        });
        if (!appointment) {
          throw new NotFoundException('Cita vinculada no encontrada');
        }
        serviceAmount = Number(appointment.priceTotal);
      }

      const productIds = params.items.map((item) => item.productId);
      const products =
        productIds.length > 0
          ? await tx.product.findMany({
              where: {
                tenantId: params.tenantId,
                id: { in: productIds },
                isActive: true,
              },
            })
          : [];

      const productMap = new Map(products.map((p) => [p.id, p]));
      for (const item of params.items) {
        if (!productMap.has(item.productId)) {
          throw new NotFoundException(
            `Producto activo '${item.productId}' no encontrado`,
          );
        }
      }

      let productsSubtotal = 0;
      let totalCost = 0;
      const saleItemsData: Prisma.SaleItemCreateWithoutSaleInput[] = [];
      const lowStockProducts: LowStockAlertItem[] = [];

      for (const item of params.items) {
        const product = productMap.get(item.productId)!;

        // Decremento atomico condicional para evitar condiciones de carrera sobre inventario
        const updatedCount = await tx.product.updateMany({
          where: {
            id: item.productId,
            tenantId: params.tenantId,
            isActive: true,
            stock: { gte: item.quantity },
          },
          data: {
            stock: { decrement: item.quantity },
          },
        });

        if (updatedCount.count === 0) {
          throw new BadRequestException(
            `Stock insuficiente para el producto '${product.name}' (disponible: ${product.stock}, solicitado: ${item.quantity})`,
          );
        }

        const unitPrice = Number(product.salePrice);
        const unitCost = Number(product.costPrice);
        const lineTotal = Number((unitPrice * item.quantity).toFixed(2));

        productsSubtotal += lineTotal;
        totalCost += unitCost * item.quantity;

        saleItemsData.push({
          product: { connect: { id: product.id } },
          quantity: item.quantity,
          unitPrice,
          unitCost,
          lineTotal,
        });
      }

      if (productIds.length > 0) {
        const updatedProducts = await tx.product.findMany({
          where: { tenantId: params.tenantId, id: { in: productIds } },
          select: {
            id: true,
            name: true,
            sku: true,
            stock: true,
            minStock: true,
          },
        });
        for (const p of updatedProducts) {
          if (p.stock <= p.minStock) {
            lowStockProducts.push({
              productId: p.id,
              name: p.name,
              sku: p.sku,
              stock: p.stock,
              minStock: p.minStock,
            });
          }
        }
      }

      const subtotal = Number((productsSubtotal + serviceAmount).toFixed(2));
      let discountTotal = 0;
      if (params.discountRule) {
        let discountBase = subtotal;
        if (params.discountRule.applicableScope === DiscountScope.PRODUCTS) {
          discountBase = productsSubtotal;
        } else if (
          params.discountRule.applicableScope === DiscountScope.SERVICES
        ) {
          discountBase = serviceAmount;
        }
        discountTotal = params.calculateDiscount(
          params.discountRule,
          discountBase,
        );
      }

      const total = Number(Math.max(0, subtotal - discountTotal).toFixed(2));
      const profitMargin = Number((total - totalCost).toFixed(2));

      const sale = await tx.sale.create({
        data: {
          tenantId: params.tenantId,
          customerId: params.customerId ?? null,
          appointmentId: params.appointmentId ?? null,
          discountRuleId: params.discountRule?.id ?? null,
          subtotal,
          discountTotal,
          total,
          profitMargin,
          paymentMethod: params.paymentMethod,
          items: {
            create: saleItemsData,
          },
        },
        include: SALE_INCLUDE,
      });

      return { sale, lowStockProducts };
    });
  }

  async getSummaryData(tenantId: string, from: Date, to: Date) {
    const saleWhere: Prisma.SaleWhereInput = {
      tenantId,
      soldAt: { gte: from, lte: to },
    };

    const [
      salesAggregate,
      paymentGroups,
      saleItems,
      standaloneCompletedAppointments,
    ] = await Promise.all([
      this.prisma.sale.aggregate({
        where: saleWhere,
        _count: { id: true },
        _sum: {
          subtotal: true,
          discountTotal: true,
          total: true,
        },
      }),
      this.prisma.sale.groupBy({
        by: ['paymentMethod'],
        where: saleWhere,
        _count: { id: true },
        _sum: { total: true },
      }),
      this.prisma.saleItem.findMany({
        where: { sale: saleWhere },
        select: {
          productId: true,
          quantity: true,
          unitCost: true,
          lineTotal: true,
          product: {
            select: { name: true, sku: true },
          },
        },
      }),
      this.prisma.appointment.aggregate({
        where: {
          tenantId,
          status: AppointmentStatus.COMPLETED,
          startAt: { gte: from, lte: to },
          sales: { none: {} },
        },
        _sum: { priceTotal: true },
      }),
    ]);

    return {
      salesCount: salesAggregate._count.id,
      salesSubtotal: Number(salesAggregate._sum.subtotal ?? 0),
      salesDiscountTotal: Number(salesAggregate._sum.discountTotal ?? 0),
      salesTotal: Number(salesAggregate._sum.total ?? 0),
      standaloneServicesRevenue: Number(
        standaloneCompletedAppointments._sum.priceTotal ?? 0,
      ),
      paymentGroups: paymentGroups.map((g) => ({
        paymentMethod: g.paymentMethod,
        count: g._count.id,
        total: Number(g._sum.total ?? 0),
      })),
      saleItems: saleItems.map((item) => ({
        productId: item.productId,
        name: item.product.name,
        sku: item.product.sku,
        quantity: item.quantity,
        unitCost: Number(item.unitCost),
        lineTotal: Number(item.lineTotal),
      })),
    };
  }
}
