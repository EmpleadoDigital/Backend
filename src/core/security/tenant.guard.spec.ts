import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { TenantGuard } from './tenant.guard.js';

describe('TenantGuard', () => {
  const guard = new TenantGuard();

  const createMockContext = (params: any, query: any, headers: any, user: any) => {
    return {
      switchToHttp: () => ({
        getRequest: () => ({
          params,
          query,
          headers,
          user,
        }),
      }),
    } as unknown as ExecutionContext;
  };

  it('allows access if no target tenant is specified in route or headers', () => {
    const context = createMockContext({}, {}, {}, { tenantId: 'tenant-1' });
    expect(guard.canActivate(context)).toBe(true);
  });

  it('throws UnauthorizedException if tenant is requested but user is not authenticated', () => {
    const context = createMockContext({ tenantId: 'tenant-1' }, {}, {}, undefined);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('allows SUPER_ADMIN to access any tenant', () => {
    const context = createMockContext(
      { tenantId: 'tenant-target' },
      {},
      {},
      { userId: 'admin-1', role: UserRole.SUPER_ADMIN, tenantId: null },
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('allows OWNER to access resources of their own tenant', () => {
    const context = createMockContext(
      { tenantId: 'my-tenant' },
      {},
      {},
      { userId: 'owner-1', role: UserRole.OWNER, tenantId: 'my-tenant' },
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('throws ForbiddenException if OWNER tries to access a different tenant', () => {
    const context = createMockContext(
      { tenantId: 'other-tenant' },
      {},
      {},
      { userId: 'owner-1', role: UserRole.OWNER, tenantId: 'my-tenant' },
    );
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
