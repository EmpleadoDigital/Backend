import { SecurityEventType, UserRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { AuditLogRepository } from '../repositories/audit-log.repository.js';
import { AuditLogService } from './audit-log.service.js';

describe('AuditLogService', () => {
  let service: AuditLogService;
  let mockRepo: any;

  const mockOwner: AuthenticatedUser = {
    userId: 'user-1',
    email: 'owner@test.local',
    role: UserRole.OWNER,
    tenantId: 'tenant-1',
  };

  const mockAdmin: AuthenticatedUser = {
    userId: 'admin-1',
    email: 'admin@test.local',
    role: UserRole.SUPER_ADMIN,
    tenantId: null,
  };

  beforeEach(() => {
    mockRepo = {
      createLog: vi.fn(),
      findLogs: vi.fn(),
    };
    service = new AuditLogService(mockRepo as AuditLogRepository);
  });

  it('persists security audit log', async () => {
    mockRepo.createLog.mockResolvedValue({ id: 'log-1' });

    await service.logEvent({
      tenantId: 'tenant-1',
      userId: 'user-1',
      eventType: SecurityEventType.LOGIN_SUCCESS,
      ipAddress: '127.0.0.1',
      metadata: { browser: 'Chrome' },
    });

    expect(mockRepo.createLog).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: SecurityEventType.LOGIN_SUCCESS,
        tenantId: 'tenant-1',
      }),
    );
  });

  it('filters audit logs by tenantId for non-superadmin users', async () => {
    mockRepo.findLogs.mockResolvedValue({
      data: [
        {
          id: 'log-1',
          eventType: SecurityEventType.LOGIN_SUCCESS,
          ipAddress: '127.0.0.1',
          userId: 'user-1',
          tenantId: 'tenant-1',
          metadataJson: { browser: 'Chrome' },
          createdAt: new Date(),
        },
      ],
      total: 1,
    });

    const result = await service.getAuditLogs(mockOwner, { page: 1, limit: 10 });

    expect(mockRepo.findLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        isSuperAdmin: false,
        page: 1,
        limit: 10,
      }),
    );
    expect(result.data).toHaveLength(1);
    expect(result.total).toBe(1);
  });

  it('allows SUPER_ADMIN to query logs across tenants', async () => {
    mockRepo.findLogs.mockResolvedValue({
      data: [],
      total: 0,
    });

    await service.getAuditLogs(mockAdmin, { page: 1, limit: 20 });

    expect(mockRepo.findLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        isSuperAdmin: true,
      }),
    );
  });
});
