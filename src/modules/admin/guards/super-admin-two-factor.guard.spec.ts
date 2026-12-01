import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../core/prisma/prisma.service.js';
import { SuperAdminTwoFactorGuard } from './super-admin-two-factor.guard.js';

function createContext(user?: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('SuperAdminTwoFactorGuard (BE-38)', () => {
  let prisma: { user: { findUnique: ReturnType<typeof vi.fn> } };
  let guard: SuperAdminTwoFactorGuard;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: vi.fn(),
      },
    };
    guard = new SuperAdminTwoFactorGuard(prisma as unknown as PrismaService);
  });

  it('rejects OWNER or STAFF with 403 Forbidden', async () => {
    await expect(
      guard.canActivate(
        createContext({
          userId: 'u1',
          role: UserRole.OWNER,
          twoFactorVerified: true,
        }),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects SUPER_ADMIN without verified 2FA in session with ADMIN_2FA_REQUIRED', async () => {
    prisma.user.findUnique.mockResolvedValue({
      isActive: true,
      twoFactorEnabled: true,
    });

    await expect(
      guard.canActivate(
        createContext({
          userId: 'adm-1',
          role: UserRole.SUPER_ADMIN,
          twoFactorVerified: false,
        }),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows active SUPER_ADMIN with 2FA enabled and verified in token', async () => {
    prisma.user.findUnique.mockResolvedValue({
      isActive: true,
      twoFactorEnabled: true,
    });

    const allowed = await guard.canActivate(
      createContext({
        userId: 'adm-1',
        role: UserRole.SUPER_ADMIN,
        twoFactorVerified: true,
      }),
    );

    expect(allowed).toBe(true);
  });
});
