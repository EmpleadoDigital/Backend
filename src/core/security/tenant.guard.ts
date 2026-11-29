import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../../modules/auth/entities/authenticated-user.entity.js';

type RequestWithUser = Request & {
  user?: AuthenticatedUser;
  params: Record<string, string>;
  query: Record<string, string | undefined>;
};

@Injectable()
export class TenantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const user = request.user;

    const targetTenantId =
      request.params?.tenantId ||
      request.query?.tenantId ||
      (request.headers['x-tenant-id'] as string | undefined);

    if (!targetTenantId) {
      return true;
    }

    if (!user) {
      throw new UnauthorizedException('Usuario no autenticado para verificar aislamiento de tenant');
    }

    if (user.role === UserRole.SUPER_ADMIN) {
      return true;
    }

    if (!user.tenantId || user.tenantId !== targetTenantId) {
      throw new ForbiddenException(
        'Acceso denegado: no tienes permisos para acceder o modificar recursos de otro negocio',
      );
    }

    return true;
  }
}
