import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { CHECK_QUOTA_KEY } from '../decorators/check-quota.decorator.js';
import { REQUIRES_FEATURE_KEY } from '../decorators/requires-feature.decorator.js';
import { PlansService } from '../services/plans.service.js';
import type {
  PlanFeatureKey,
  PlanQuotaKey,
} from '../types/plan-features.type.js';

type RequestWithUser = Request & {
  user?: AuthenticatedUser;
  params: Record<string, string>;
};

@Injectable()
export class PlanGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly plansService: PlansService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredFeature = this.reflector.getAllAndOverride<
      PlanFeatureKey | undefined
    >(REQUIRES_FEATURE_KEY, [context.getHandler(), context.getClass()]);

    const requiredQuota = this.reflector.getAllAndOverride<
      PlanQuotaKey | undefined
    >(CHECK_QUOTA_KEY, [context.getHandler(), context.getClass()]);

    if (!requiredFeature && !requiredQuota) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException(
        'Usuario no autenticado para verificar plan de suscripcion',
      );
    }

    // Super admin can bypass plan limitations
    if (user.role === UserRole.SUPER_ADMIN) {
      return true;
    }

    const tenantId = user.tenantId || request.params?.tenantId;
    if (!tenantId) {
      throw new UnauthorizedException(
        'No se encontro tenantId asociado para validar suscripcion',
      );
    }

    if (requiredFeature) {
      await this.plansService.validateFeature(tenantId, requiredFeature);
    }

    if (requiredQuota) {
      await this.plansService.validateQuota(tenantId, requiredQuota);
    }

    return true;
  }
}
