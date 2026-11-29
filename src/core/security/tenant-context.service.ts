import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { UserRole } from '@prisma/client';

export interface TenantContextStore {
  tenantId: string | null;
  userId?: string;
  role?: UserRole;
  isSuperAdmin?: boolean;
}

@Injectable()
export class TenantContextService {
  private readonly als = new AsyncLocalStorage<TenantContextStore>();

  run<R>(store: TenantContextStore, fn: () => R): R {
    return this.als.run(store, fn);
  }

  getStore(): TenantContextStore | undefined {
    return this.als.getStore();
  }

  getTenantId(): string | null {
    return this.als.getStore()?.tenantId ?? null;
  }

  isSuperAdmin(): boolean {
    const store = this.als.getStore();
    return Boolean(store?.isSuperAdmin || store?.role === UserRole.SUPER_ADMIN);
  }

  hasTenantContext(): boolean {
    return this.getTenantId() !== null;
  }
}
