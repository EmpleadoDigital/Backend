import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { RolesGuard } from './roles.guard.js';

describe('RolesGuard', () => {
  const createMockContext = (user?: any) => {
    return {
      getHandler: vi.fn(),
      getClass: vi.fn(),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    } as unknown as ExecutionContext;
  };

  it('allows access if no @Roles() metadata is present', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(undefined),
    } as unknown as Reflector;

    const guard = new RolesGuard(reflector);
    const context = createMockContext();

    expect(guard.canActivate(context)).toBe(true);
  });

  it('throws UnauthorizedException if user is not attached to request', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue([UserRole.OWNER]),
    } as unknown as Reflector;

    const guard = new RolesGuard(reflector);
    const context = createMockContext(undefined);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('allows access if user has required role', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue([UserRole.OWNER, UserRole.SUPER_ADMIN]),
    } as unknown as Reflector;

    const guard = new RolesGuard(reflector);
    const context = createMockContext({
      userId: '1',
      role: UserRole.OWNER,
    });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('throws ForbiddenException if user lacks required role', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue([UserRole.SUPER_ADMIN]),
    } as unknown as Reflector;

    const guard = new RolesGuard(reflector);
    const context = createMockContext({
      userId: '1',
      role: UserRole.STAFF,
    });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
