import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import type { AuthenticatedUser } from '../../modules/auth/entities/authenticated-user.entity.js';
import {
  TenantContextService,
  type TenantContextStore,
} from './tenant-context.service.js';

type RequestWithUser = Request & {
  user?: AuthenticatedUser;
  params: Record<string, string>;
};

@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(private readonly tenantContext: TenantContextService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const user = request.user;

    const requestedTenantId =
      request.params?.tenantId ||
      (request.headers['x-tenant-id'] as string | undefined);

    let activeTenantId: string | null = user?.tenantId ?? null;

    if (user?.role === UserRole.SUPER_ADMIN && requestedTenantId) {
      activeTenantId = requestedTenantId;
    }

    const store: TenantContextStore = {
      tenantId: activeTenantId,
      userId: user?.userId,
      role: user?.role,
      isSuperAdmin: user?.role === UserRole.SUPER_ADMIN,
    };

    return new Observable((subscriber) => {
      this.tenantContext.run(store, () => {
        next.handle().subscribe(subscriber);
      });
    });
  }
}
