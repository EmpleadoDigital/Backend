import { PlanCode, SecurityEventType, SubscriptionStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeService } from '../../../core/realtime/realtime.service.js';
import type { AdminRepository } from '../repositories/admin.repository.js';
import { AdminService } from './admin.service.js';

describe('AdminService (BE-38)', () => {
  let service: AdminService;
  let repository: {
    getPlatformMetrics: ReturnType<typeof vi.fn>;
    listTenants: ReturnType<typeof vi.fn>;
    updateTenantOverride: ReturnType<typeof vi.fn>;
    listSecurityLogs: ReturnType<typeof vi.fn>;
  };
  let realtimeService: { emitToTenant: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    repository = {
      getPlatformMetrics: vi.fn(async () => ({
        tenants: { total: 5, active: 4, inactive: 1 },
        subscriptions: {
          active: 4,
          cancelled: 1,
          mrrMxn: 1800,
          churnRatePercent: 20,
        },
        aiUsage: {
          executionsCount: 12,
          inputTokens: 3000,
          outputTokens: 1500,
          totalTokens: 4500,
        },
        whatsappUsage: {
          totalMessages: 50,
          outboundMessages: 30,
          inboundMessages: 20,
          failedMessages: 1,
        },
      })),
      listTenants: vi.fn(async () => ({
        data: [{ id: 'ten-1', name: 'Barberia', planCode: PlanCode.PRO }],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      })),
      updateTenantOverride: vi.fn(async () => ({
        id: 'ten-1',
        name: 'Barberia',
        slug: 'barberia',
        isActive: true,
        planCode: PlanCode.PRO,
        subscriptionStatus: SubscriptionStatus.ACTIVE,
        planChanged: true,
      })),
      listSecurityLogs: vi.fn(async () => ({
        data: [{ id: 'log-1', eventType: SecurityEventType.SECRET_UPDATED }],
        meta: { page: 1, limit: 30, total: 1, totalPages: 1 },
      })),
    };
    realtimeService = { emitToTenant: vi.fn() };

    service = new AdminService(
      repository as unknown as AdminRepository,
      realtimeService as unknown as RealtimeService,
    );
  });

  it('returns global SaaS metrics including MRR, Gemini tokens and WhatsApp counts', async () => {
    const metrics = await service.getMetrics();
    expect(metrics.subscriptions.mrrMxn).toBe(1800);
    expect(metrics.aiUsage.totalTokens).toBe(4500);
    expect(metrics.whatsappUsage.totalMessages).toBe(50);
  });

  it('overrides tenant plan and emits subscription:updated via Socket.IO', async () => {
    const updated = await service.updateTenantOverride({
      tenantId: 'ten-1',
      actorUserId: 'adm-1',
      ipAddress: '127.0.0.1',
      dto: { planCode: PlanCode.PRO, reason: 'QA override' },
    });

    expect(updated.planCode).toBe(PlanCode.PRO);
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'ten-1',
      'subscription:updated',
      expect.objectContaining({
        planCode: PlanCode.PRO,
        source: 'super_admin_override',
      }),
    );
  });

  it('delegates paginated tenants and security audit log filters', async () => {
    const tenants = await service.listTenants({ page: 1, limit: 20 });
    const logs = await service.listSecurityLogs({
      eventType: SecurityEventType.SECRET_UPDATED,
    });

    expect(tenants.data).toHaveLength(1);
    expect(logs.data).toHaveLength(1);
  });
});
