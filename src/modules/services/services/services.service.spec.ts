import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServicesRepository } from '../repositories/services.repository.js';
import { ServicesService } from './services.service.js';

describe('ServicesService', () => {
  let repo: {
    findManyByTenant: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    countActiveFutureAppointments: ReturnType<typeof vi.fn>;
  };
  let service: ServicesService;

  beforeEach(() => {
    repo = {
      findManyByTenant: vi.fn(),
      findById: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      countActiveFutureAppointments: vi.fn(),
    };
    service = new ServicesService(repo as unknown as ServicesRepository);
  });

  it('rejects depositAmount greater than price', async () => {
    await expect(
      service.create('ten_1', {
        name: 'Corte',
        durationMin: 30,
        price: 100,
        depositAmount: 150,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents deactivating service when future active appointments exist', async () => {
    repo.findById.mockResolvedValue({ id: 'srv_1', tenantId: 'ten_1', price: 200 });
    repo.countActiveFutureAppointments.mockResolvedValue(2);

    await expect(service.deactivate('ten_1', 'srv_1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('soft-deletes service when there are no future active appointments', async () => {
    repo.findById.mockResolvedValue({ id: 'srv_1', tenantId: 'ten_1', price: 200 });
    repo.countActiveFutureAppointments.mockResolvedValue(0);
    repo.update.mockResolvedValue({
      id: 'srv_1',
      tenantId: 'ten_1',
      name: 'Corte',
      description: null,
      durationMin: 30,
      bufferMin: 0,
      price: 200,
      depositAmount: null,
      color: '#2B2D31',
      isActive: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const res = await service.deactivate('ten_1', 'srv_1');
    expect(res.isActive).toBe(false);
  });
});
