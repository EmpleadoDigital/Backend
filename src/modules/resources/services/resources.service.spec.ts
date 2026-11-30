import { BadRequestException, ConflictException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import type { PasswordService } from '../../auth/services/password.service.js';
import { STANDARD_WEEKLY_HOURS } from '../../onboarding/entities/business-template.entity.js';
import type { ResourcesRepository } from '../repositories/resources.repository.js';
import { ResourcesService } from './resources.service.js';

describe('ResourcesService', () => {
  const owner: AuthenticatedUser = {
    userId: 'usr_owner',
    email: 'owner@demo.local',
    role: UserRole.OWNER,
    tenantId: 'ten_1',
  };
  const staff: AuthenticatedUser = {
    userId: 'usr_staff',
    email: 'staff@demo.local',
    role: UserRole.STAFF,
    tenantId: 'ten_1',
  };

  let repo: {
    findTenantBasic: ReturnType<typeof vi.fn>;
    findManyByTenant: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    findUserByEmail: ReturnType<typeof vi.fn>;
    findUserInTenant: ReturnType<typeof vi.fn>;
    findStaffByTenant: ReturnType<typeof vi.fn>;
    createStaffTransaction: ReturnType<typeof vi.fn>;
  };
  let passwordService: { hash: ReturnType<typeof vi.fn> };
  let service: ResourcesService;

  beforeEach(() => {
    repo = {
      findTenantBasic: vi.fn(),
      findManyByTenant: vi.fn().mockResolvedValue([]),
      findById: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      findUserByEmail: vi.fn(),
      findUserInTenant: vi.fn(),
      findStaffByTenant: vi.fn(),
      createStaffTransaction: vi.fn(),
    };
    passwordService = {
      hash: vi.fn().mockResolvedValue('$argon2id$hashed'),
    };
    service = new ResourcesService(
      repo as unknown as ResourcesRepository,
      passwordService as unknown as PasswordService,
    );
  });

  it('scopes listResources to assigned userId when caller is STAFF', async () => {
    await service.listResources(staff, 'ten_1', true);
    expect(repo.findManyByTenant).toHaveBeenCalledWith('ten_1', {
      includeInactive: false,
      userId: 'usr_staff',
    });

    await service.listResources(owner, 'ten_1', true);
    expect(repo.findManyByTenant).toHaveBeenCalledWith('ten_1', {
      includeInactive: true,
      userId: undefined,
    });
  });

  it('rejects overlapping time blocks in weekly working hours', async () => {
    repo.findById.mockResolvedValue({ id: 'res_1', tenantId: 'ten_1' });

    await expect(
      service.updateHours('ten_1', 'res_1', {
        workingHours: {
          ...STANDARD_WEEKLY_HOURS,
          monday: [
            { start: '09:00', end: '13:00' },
            { start: '12:00', end: '17:00' },
          ],
        },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('creates STAFF user with Argon2id and rejects duplicate email', async () => {
    repo.findUserByEmail.mockResolvedValueOnce({ id: 'existing' });
    await expect(
      service.createStaff('ten_1', {
        fullName: 'Mateo',
        email: 'mateo@demo.local',
        password: 'Password123',
      }),
    ).rejects.toThrow(ConflictException);

    repo.findUserByEmail.mockResolvedValueOnce(null);
    repo.findById.mockResolvedValueOnce({ id: 'res_1', tenantId: 'ten_1' });
    repo.createStaffTransaction.mockResolvedValueOnce({
      user: {
        id: 'usr_staff_2',
        email: 'mateo@demo.local',
        fullName: 'Mateo',
        phone: null,
        role: UserRole.STAFF,
        isActive: true,
      },
      resourceId: 'res_1',
    });

    const created = await service.createStaff('ten_1', {
      fullName: 'Mateo',
      email: 'MATEO@demo.local',
      password: 'Password123',
      resourceId: 'res_1',
    });

    expect(passwordService.hash).toHaveBeenCalledWith('Password123');
    expect(created.resourceId).toBe('res_1');
  });
});
