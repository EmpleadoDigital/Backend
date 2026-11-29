import { NotFoundException } from '@nestjs/common';
import { PlanCode, SubscriptionStatus } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanLimitReachedException } from '../errors/plan-limit-reached.exception.js';
import { PlansRepository } from '../repositories/plans.repository.js';
import { PlansService } from './plans.service.js';

describe('PlansService', () => {
  let service: PlansService;
  let mockRepo: any;

  const mockFreePlan = {
    id: 'plan-free',
    code: PlanCode.FREE,
    name: 'Gratis',
    monthlyPriceMxn: '0.00',
    setupFeeMxn: '0.00',
    maxUsers: 1,
    maxResources: 2,
    maxAppointmentsMonth: null,
    maxCustomers: null,
    maxProducts: 30,
    maxAiRequestsMonth: 0,
    featuresJson: {
      whatsapp_automation: false,
      copilot_basic: false,
      google_calendar: false,
    },
  };

  const mockBasicPlan = {
    id: 'plan-basic',
    code: PlanCode.BASIC,
    name: 'Basico',
    monthlyPriceMxn: '400.00',
    setupFeeMxn: '300.00',
    maxUsers: 1,
    maxResources: 3,
    maxAppointmentsMonth: 300,
    maxCustomers: null,
    maxProducts: 150,
    maxAiRequestsMonth: 150,
    featuresJson: {
      whatsapp_automation: true,
      copilot_basic: true,
      google_calendar: true,
    },
  };

  beforeEach(() => {
    mockRepo = {
      findAllPlans: vi.fn(),
      findActiveTenantSubscription: vi.fn(),
      countActiveResources: vi.fn(),
      countCustomers: vi.fn(),
      countActiveProducts: vi.fn(),
      countActiveUsers: vi.fn(),
      countAppointmentsInPeriod: vi.fn(),
    };
    service = new PlansService(mockRepo as PlansRepository);
  });

  describe('getPlans', () => {
    it('returns all plans formatted', async () => {
      mockRepo.findAllPlans.mockResolvedValue([mockFreePlan, mockBasicPlan]);

      const plans = await service.getPlans();
      expect(plans).toHaveLength(2);
      expect(plans[0].code).toBe(PlanCode.FREE);
      expect(plans[0].monthlyPriceMxn).toBe(0);
      expect(plans[1].monthlyPriceMxn).toBe(400);
    });
  });

  describe('getTenantUsage', () => {
    it('computes quota usage percentages and exceeded flags', async () => {
      mockRepo.findActiveTenantSubscription.mockResolvedValue({
        tenantId: 'tenant-1',
        status: SubscriptionStatus.ACTIVE,
        currentPeriodStart: new Date('2026-11-01'),
        currentPeriodEnd: new Date('2026-11-30'),
        aiRequestsUsed: 75,
        plan: mockBasicPlan,
      });

      mockRepo.countActiveResources.mockResolvedValue(2);
      mockRepo.countCustomers.mockResolvedValue(50);
      mockRepo.countActiveProducts.mockResolvedValue(150); // limit reached
      mockRepo.countActiveUsers.mockResolvedValue(1);
      mockRepo.countAppointmentsInPeriod.mockResolvedValue(100);

      const usage = await service.getTenantUsage('tenant-1');

      expect(usage.tenantId).toBe('tenant-1');
      expect(usage.plan.code).toBe(PlanCode.BASIC);
      expect(usage.quotas.resources.currentUsage).toBe(2);
      expect(usage.quotas.resources.limit).toBe(3);
      expect(usage.quotas.resources.isExceeded).toBe(false);

      expect(usage.quotas.products.currentUsage).toBe(150);
      expect(usage.quotas.products.limit).toBe(150);
      expect(usage.quotas.products.isExceeded).toBe(true);

      expect(usage.quotas.aiRequestsMonth.currentUsage).toBe(75);
      expect(usage.quotas.aiRequestsMonth.limit).toBe(150);
      expect(usage.quotas.aiRequestsMonth.percentage).toBe(50);
    });

    it('throws NotFoundException if tenant has no active subscription', async () => {
      mockRepo.findActiveTenantSubscription.mockResolvedValue(null);
      await expect(service.getTenantUsage('tenant-none')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('validateFeature', () => {
    it('allows access when feature is enabled in active plan', async () => {
      mockRepo.findActiveTenantSubscription.mockResolvedValue({
        tenantId: 'tenant-1',
        plan: mockBasicPlan,
      });

      await expect(
        service.validateFeature('tenant-1', 'whatsapp_automation'),
      ).resolves.toBeUndefined();
    });

    it('throws PlanLimitReachedException when feature is disabled in plan', async () => {
      mockRepo.findActiveTenantSubscription.mockResolvedValue({
        tenantId: 'tenant-1',
        plan: mockFreePlan,
      });

      try {
        await service.validateFeature('tenant-1', 'whatsapp_automation');
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(PlanLimitReachedException);
        const res = (error as PlanLimitReachedException).getResponse() as any;
        expect(res.code).toBe('PLAN_LIMIT_REACHED');
        expect(res.feature).toBe('whatsapp_automation');
        expect(res.currentPlan).toBe(PlanCode.FREE);
        expect(res.requiredPlan).toBe(PlanCode.BASIC);
      }
    });
  });

  describe('validateQuota', () => {
    it('allows creation when within quota limits', async () => {
      mockRepo.findActiveTenantSubscription.mockResolvedValue({
        tenantId: 'tenant-1',
        plan: mockFreePlan,
      });
      mockRepo.countActiveResources.mockResolvedValue(1); // limit is 2

      await expect(
        service.validateQuota('tenant-1', 'resources'),
      ).resolves.toBeUndefined();
    });

    it('throws PlanLimitReachedException when quota limit is reached or exceeded', async () => {
      mockRepo.findActiveTenantSubscription.mockResolvedValue({
        tenantId: 'tenant-1',
        plan: mockFreePlan,
      });
      mockRepo.countActiveResources.mockResolvedValue(2); // limit is 2

      try {
        await service.validateQuota('tenant-1', 'resources');
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(PlanLimitReachedException);
        const res = (error as PlanLimitReachedException).getResponse() as any;
        expect(res.code).toBe('PLAN_LIMIT_REACHED');
        expect(res.feature).toBe('resources');
        expect(res.currentUsage).toBe(2);
        expect(res.limit).toBe(2);
        expect(res.requiredPlan).toBe(PlanCode.BASIC);
      }
    });
  });
});
