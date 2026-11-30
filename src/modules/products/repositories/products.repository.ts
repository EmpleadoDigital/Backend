import { Injectable } from '@nestjs/common';
import type { Prisma, Product } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import type { ProductQueryDto } from '../dto/products.dto.js';

@Injectable()
export class ProductsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findMany(
    tenantId: string,
    query: ProductQueryDto,
  ): Promise<{ items: Product[]; total: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.ProductWhereInput = {
      tenantId,
      ...(query.active !== undefined ? { isActive: query.active } : {}),
      ...(query.category?.trim()
        ? {
            category: {
              equals: query.category.trim(),
              mode: 'insensitive',
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { sku: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
        skip,
        take: limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items, total };
  }

  async findLowStock(tenantId: string): Promise<Product[]> {
    return this.prisma.product.findMany({
      where: {
        tenantId,
        isActive: true,
        stock: { lte: this.prisma.product.fields.minStock },
      },
      orderBy: [{ stock: 'asc' }, { name: 'asc' }],
    });
  }

  async findById(tenantId: string, id: string): Promise<Product | null> {
    return this.prisma.product.findFirst({
      where: { id, tenantId },
    });
  }

  async findBySku(
    tenantId: string,
    sku: string,
    excludeId?: string,
  ): Promise<Product | null> {
    return this.prisma.product.findFirst({
      where: {
        tenantId,
        sku,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
  }

  async create(data: {
    tenantId: string;
    sku: string | null;
    name: string;
    category: string | null;
    salePrice: number;
    costPrice: number;
    stock: number;
    minStock: number;
    imageUrl: string | null;
  }): Promise<Product> {
    return this.prisma.product.create({
      data,
    });
  }

  async update(
    tenantId: string,
    id: string,
    data: Prisma.ProductUpdateManyMutationInput,
  ): Promise<Product> {
    await this.prisma.product.updateMany({
      where: { id, tenantId },
      data,
    });
    const updated = await this.findById(tenantId, id);
    if (!updated) {
      throw new Error('Producto no encontrado tras actualizacion');
    }
    return updated;
  }
}
