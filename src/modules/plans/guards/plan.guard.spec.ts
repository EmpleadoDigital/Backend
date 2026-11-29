import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanGuard } from './plan.guard.js';

describe('PlanGuard', () => {
  let guard: PlanGuard;
  let mockReflector: any;
  let mockPlansService: any;

  beforeEach(() => {
    mockReflector = {
      getAllAndOverride: vi.fn(),
    };
    mockPlansService = {
      validateFeature: vi.fn(),
      validateQuota: vi.fn(),
    };
    guard = new PlanGuard(mockReflector as Reflector, mockPlansService);
  });

  const createMockContext = (user?: any, params: any = {}) => {
    return {
      getHandler: vi.fn(),
      getClass: vi.fn(),
      switchToHttp: () => ({
        getRequest: () => ({ user, params }),
      }),
    } as unknown as ExecutionContext;
  };

  it('allows access if neither @RequiresFeature nor @CheckQuota is set', async () => {
    mockReflector.getAllAndOverride.mockReturnValue(undefined);

    const context = createMockContext({ userId: '1', role: UserRole.OWNER });
    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(mockPlansService.validateFeature).not.toHaveBeenCalled();
    expect(mockPlansService.validateQuota).not.toHaveBeenCalled();
  });

  it('bypasses checks for SUPER_ADMIN', async () => {
    mockReflector.getAllAndOverride.mockReturnValueOnce('whatsapp_automation');

    const context = createMockContext({
      userId: 'admin-1',
      role: UserRole.SUPER_ADMIN,
    });
    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(mockPlansService.validateFeature).not.toHaveBeenCalled();
  });

  it('invokes validateFeature when @RequiresFeature is present', async () => {
    mockReflector.getAllAndOverride
      .mockReturnValueOnce('whatsapp_automation') // feature
      .mockReturnValueOnce(undefined); // quota

    mockPlansService.validateFeature.mockResolvedValue(undefined);

    const context = createMockContext({
      userId: 'user-1',
      role: UserRole.OWNER,
      tenantId: 'tenant-123',
    });

    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(mockPlansService.validateFeature).toHaveBeenCalledWith(
      'tenant-123',
      'whatsapp_automation',
    );
  });

  it('invokes validateQuota when @CheckQuota is present', async () => {
    mockReflector.getAllAndOverride
      .mockReturnValueOnce(undefined) // feature
      .mockReturnValueOnce('resources'); // quota

    mockPlansService.validateQuota.mockResolvedValue(undefined);

    const context = createMockContext({
      userId: 'user-1',
      role: UserRole.OWNER,
      tenantId: 'tenant-123',
    });

    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(mockPlansService.validateQuota).toHaveBeenCalledWith(
      'tenant-123',
      'resources',
    );
  });
});
