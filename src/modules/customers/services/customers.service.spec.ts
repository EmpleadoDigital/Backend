import { ConflictException } from '@nestjs/common';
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
});
