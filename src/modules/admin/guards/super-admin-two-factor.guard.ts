import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';

type RequestWithUser = Request & { user?: AuthenticatedUser };

@Injectable()
export class SuperAdminTwoFactorGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException('Autenticacion requerida');
    }

    if (user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException(
        'Acceso exclusivo para usuarios SUPER_ADMIN',
      );
    }

    const dbUser = await this.prisma.user.findUnique({
      where: { id: user.userId },
      select: { isActive: true, twoFactorEnabled: true },
    });

    if (!dbUser || !dbUser.isActive) {
      throw new ForbiddenException('Cuenta SUPER_ADMIN inactiva');
    }

    if (!dbUser.twoFactorEnabled || !user.twoFactorVerified) {
      throw new ForbiddenException({
        code: 'ADMIN_2FA_REQUIRED',
        message:
          'El acceso al portal SuperAdmin requiere autenticacion 2FA TOTP verificada en la sesion actual',
      });
    }

    return true;
  }
}
