import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProductsService } from './products.service.js';

describe('ProductsService', () => {
  const baseProduct = {
    id: 'prod-1',
    tenantId: 'tenant-1',
    sku: 'POM-001',
    name: 'Pomada Mate',
    category: 'Estilizado',
    salePrice: 250,
    costPrice: 100,
    stock: 2,
    minStock: 3,
    imageUrl: null,
    isActive: true,
    createdAt: new Date('2026-11-20T10:00:00Z'),
    updatedAt: new Date('2026-11-20T10:00:00Z'),
  };

  const createService = () => {
    const productsRepository = {
      findMany: vi.fn().mockResolvedValue({ items: [baseProduct], total: 1 }),
      findLowStock: vi.fn().mockResolvedValue([baseProduct]),
      findById: vi.fn().mockResolvedValue(baseProduct),
      findBySku: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue(baseProduct),
      update: vi.fn().mockResolvedValue(baseProduct),
    };
    const storageService = {
      uploadImage: vi.fn().mockResolvedValue({
        url: 'http://localhost:3001/uploads/tenant-1/products/img.png',
      }),
    };

    const service = new ProductsService(
      productsRepository as never,
      storageService as never,
    );

    return { service, productsRepository, storageService };
  };

  it('calcula margen unitario, porcentaje y bandera de stock minimo al crear y listar', async () => {
    const { service } = createService();

    const created = await service.create('tenant-1', {
      sku: 'POM-001',
      name: 'Pomada Mate',
      salePrice: 250,
      costPrice: 100,
      stock: 2,
      minStock: 3,
    });

    expect(created.unitMargin).toBe(150);
    expect(created.marginPercent).toBe(60);
    expect(created.isLowStock).toBe(true);

    const lowStock = await service.listLowStock('tenant-1');
    expect(lowStock).toHaveLength(1);
    expect(lowStock[0].sku).toBe('POM-001');
  });

  it('lanza ConflictException si el SKU ya existe en el tenant', async () => {
    const { service, productsRepository } = createService();
    productsRepository.findBySku.mockResolvedValue(baseProduct);

    await expect(
      service.create('tenant-1', {
        sku: 'POM-001',
        name: 'Duplicado',
        salePrice: 100,
        costPrice: 50,
        stock: 5,
        minStock: 1,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('sube imagen de producto via StorageService y actualiza imageUrl', async () => {
    const { service, productsRepository, storageService } = createService();
    productsRepository.update.mockResolvedValue({
      ...baseProduct,
      imageUrl: 'http://localhost:3001/uploads/tenant-1/products/img.png',
    });

    const updated = await service.uploadImage(
      'tenant-1',
      'prod-1',
      { originalname: 'foto.png' } as Express.Multer.File,
    );

    expect(storageService.uploadImage).toHaveBeenCalledWith(
      expect.anything(),
      'tenant-1',
      'products',
    );
    expect(updated.imageUrl).toContain('/products/img.png');

    productsRepository.findById.mockResolvedValue(null);
    await expect(service.getById('tenant-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });
});
