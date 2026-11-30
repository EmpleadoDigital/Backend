import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Product } from '@prisma/client';
import { StorageService } from '../../../core/storage/storage.service.js';
import type {
  CreateProductDto,
  PaginatedProductsResponseDto,
  ProductQueryDto,
  ProductResponseDto,
  UpdateProductDto,
} from '../dto/products.dto.js';
import { ProductsRepository } from '../repositories/products.repository.js';

@Injectable()
export class ProductsService {
  constructor(
    private readonly productsRepository: ProductsRepository,
    private readonly storageService: StorageService,
  ) {}

  async list(
    tenantId: string,
    query: ProductQueryDto,
  ): Promise<PaginatedProductsResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const { items, total } = await this.productsRepository.findMany(
      tenantId,
      query,
    );

    return {
      data: items.map((item) => this.mapProduct(item)),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async listLowStock(tenantId: string): Promise<ProductResponseDto[]> {
    const items = await this.productsRepository.findLowStock(tenantId);
    return items.map((item) => this.mapProduct(item));
  }

  async getById(tenantId: string, id: string): Promise<ProductResponseDto> {
    const product = await this.productsRepository.findById(tenantId, id);
    if (!product) {
      throw new NotFoundException('Producto no encontrado');
    }
    return this.mapProduct(product);
  }

  async create(
    tenantId: string,
    dto: CreateProductDto,
  ): Promise<ProductResponseDto> {
    const normalizedSku = dto.sku?.trim() || null;
    if (normalizedSku) {
      const duplicate = await this.productsRepository.findBySku(
        tenantId,
        normalizedSku,
      );
      if (duplicate) {
        throw new ConflictException(
          `Ya existe un producto con el SKU '${normalizedSku}'`,
        );
      }
    }

    const created = await this.productsRepository.create({
      tenantId,
      sku: normalizedSku,
      name: dto.name.trim(),
      category: dto.category?.trim() || null,
      salePrice: dto.salePrice,
      costPrice: dto.costPrice,
      stock: dto.stock,
      minStock: dto.minStock,
      imageUrl: dto.imageUrl?.trim() || null,
    });

    return this.mapProduct(created);
  }

  async update(
    tenantId: string,
    id: string,
    dto: UpdateProductDto,
  ): Promise<ProductResponseDto> {
    const existing = await this.productsRepository.findById(tenantId, id);
    if (!existing) {
      throw new NotFoundException('Producto no encontrado');
    }

    let normalizedSku: string | null | undefined;
    if (dto.sku !== undefined) {
      normalizedSku = dto.sku?.trim() || null;
      if (normalizedSku) {
        const duplicate = await this.productsRepository.findBySku(
          tenantId,
          normalizedSku,
          id,
        );
        if (duplicate) {
          throw new ConflictException(
            `Ya existe otro producto con el SKU '${normalizedSku}'`,
          );
        }
      }
    }

    const updated = await this.productsRepository.update(tenantId, id, {
      ...(normalizedSku !== undefined ? { sku: normalizedSku } : {}),
      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
      ...(dto.category !== undefined
        ? { category: dto.category?.trim() || null }
        : {}),
      ...(dto.salePrice !== undefined ? { salePrice: dto.salePrice } : {}),
      ...(dto.costPrice !== undefined ? { costPrice: dto.costPrice } : {}),
      ...(dto.stock !== undefined ? { stock: dto.stock } : {}),
      ...(dto.minStock !== undefined ? { minStock: dto.minStock } : {}),
      ...(dto.imageUrl !== undefined
        ? { imageUrl: dto.imageUrl?.trim() || null }
        : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
    });

    return this.mapProduct(updated);
  }

  async deactivate(
    tenantId: string,
    id: string,
  ): Promise<ProductResponseDto> {
    const existing = await this.productsRepository.findById(tenantId, id);
    if (!existing) {
      throw new NotFoundException('Producto no encontrado');
    }

    const updated = await this.productsRepository.update(tenantId, id, {
      isActive: false,
    });
    return this.mapProduct(updated);
  }

  async uploadImage(
    tenantId: string,
    id: string,
    file: Express.Multer.File,
  ): Promise<ProductResponseDto> {
    const existing = await this.productsRepository.findById(tenantId, id);
    if (!existing) {
      throw new NotFoundException('Producto no encontrado');
    }

    const uploaded = await this.storageService.uploadImage(
      file,
      tenantId,
      'products',
    );
    const updated = await this.productsRepository.update(tenantId, id, {
      imageUrl: uploaded.url,
    });
    return this.mapProduct(updated);
  }

  private mapProduct(product: Product): ProductResponseDto {
    const salePrice = Number(product.salePrice);
    const costPrice = Number(product.costPrice);
    const unitMargin = Number((salePrice - costPrice).toFixed(2));
    const marginPercent =
      salePrice > 0 ? Number(((unitMargin / salePrice) * 100).toFixed(2)) : 0;

    return {
      id: product.id,
      tenantId: product.tenantId,
      sku: product.sku,
      name: product.name,
      category: product.category,
      salePrice,
      costPrice,
      unitMargin,
      marginPercent,
      stock: product.stock,
      minStock: product.minStock,
      isLowStock: product.stock <= product.minStock,
      imageUrl: product.imageUrl,
      isActive: product.isActive,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    };
  }
}
