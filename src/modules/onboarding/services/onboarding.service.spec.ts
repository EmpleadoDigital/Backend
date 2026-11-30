import { ConflictException } from '@nestjs/common';
import { BusinessType, PlanCode } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanLimitReachedException } from '../../plans/errors/plan-limit-reached.exception.js';
import type { OnboardingRepository } from '../repositories/onboarding.repository.js';
import { OnboardingService } from './onboarding.service.js';

describe('OnboardingService', () => {
  let repo: {
    findTenantById: ReturnType<typeof vi.fn>;
    completeOnboardingTransaction: ReturnType<typeof vi.fn>;
  };
  let service: OnboardingService;

  beforeEach(() => {
    repo = {
      findTenantById: vi.fn(),
      completeOnboardingTransaction: vi.fn(),
    };
    service = new OnboardingService(repo as unknown as OnboardingRepository);
  });

  it('returns templates for all business types including CLINIC and BARBERSHOP', () => {
    const templates = service.getTemplates();
    const clinic = templates.find((t) => t.businessType === BusinessType.CLINIC);
    const barbershop = templates.find(
      (t) => t.businessType === BusinessType.BARBERSHOP,
    );

    expect(templates.length).toBeGreaterThanOrEqual(6);
    expect(clinic?.customerLabel).toBe('Paciente');
    expect(clinic?.resourceLabel).toBe('Doctor');
    expect(barbershop?.resourceLabel).toBe('Barbero');
  });

  it('completes onboarding for CLINIC with Paciente/Doctor labels and default services', async () => {
    repo.findTenantById.mockResolvedValue({
      id: 'ten_1',
      onboardingCompleted: false,
      subscription: {
        plan: { code: PlanCode.FREE, maxResources: 2 },
      },
      _count: { resources: 0, services: 0 },
    });
    repo.completeOnboardingTransaction.mockResolvedValue({
      tenant: {
        id: 'ten_1',
        businessType: BusinessType.CLINIC,
        customerLabel: 'Paciente',
        resourceLabel: 'Doctor',
        onboardingCompleted: true,
      },
      resourcesCreated: 1,
      servicesCreated: 2,
    });

    const result = await service.completeOnboarding('ten_1', {
      businessType: BusinessType.CLINIC,
    });

    expect(result.onboardingCompleted).toBe(true);
    expect(result.customerLabel).toBe('Paciente');
    expect(result.resourceLabel).toBe('Doctor');
    expect(result.servicesCreated).toBe(2);
    expect(repo.completeOnboardingTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'ten_1',
        businessType: BusinessType.CLINIC,
        customerLabel: 'Paciente',
        resourceLabel: 'Doctor',
      }),
    );
  });

  it('throws ConflictException if onboarding was already completed', async () => {
    repo.findTenantById.mockResolvedValue({
      id: 'ten_1',
      onboardingCompleted: true,
    });

    await expect(
      service.completeOnboarding('ten_1', {
        businessType: BusinessType.BARBERSHOP,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('enforces plan maxResources limit during onboarding', async () => {
    repo.findTenantById.mockResolvedValue({
      id: 'ten_1',
      onboardingCompleted: false,
      subscription: {
        plan: { code: PlanCode.FREE, maxResources: 2 },
      },
      _count: { resources: 0, services: 0 },
    });

    await expect(
      service.completeOnboarding('ten_1', {
        businessType: BusinessType.BARBERSHOP,
        resources: [
          { name: 'R1' },
          { name: 'R2' },
          { name: 'R3' },
        ],
      }),
    ).rejects.toThrow(PlanLimitReachedException);
  });
});
