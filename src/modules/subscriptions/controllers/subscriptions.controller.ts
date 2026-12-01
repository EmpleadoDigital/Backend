import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import { RolesGuard } from '../../../core/guards/roles.guard.js';
import { TenantGuard } from '../../../core/security/tenant.guard.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import {
  ActivatePayPalSubscriptionDto,
  CancelSubscriptionDto,
  CreatePayPalSubscriptionDto,
} from '../dto/subscriptions.dto.js';
import { SubscriptionsService } from '../services/subscriptions.service.js';

@ApiTags('Subscriptions')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard)
@Roles(UserRole.OWNER)
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new BadRequestException(
        'La cuenta no tiene un negocio (tenant) asignado',
      );
    }
    return user.tenantId;
  }

  @Get('current')
  @ApiOperation({
    summary: 'Obtiene la suscripcion SaaS actual del negocio del OWNER',
  })
  getCurrent(@CurrentUser() user: AuthenticatedUser) {
    return this.subscriptionsService.getCurrentSubscription(
      this.requireTenantId(user),
    );
  }

  @Post('paypal/create')
  @ApiOperation({
    summary:
      'Crea orden/suscripcion real en PayPal Sandbox para BASIC o PRO y devuelve approvalUrl',
  })
  createPayPalSubscription(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePayPalSubscriptionDto,
  ) {
    return this.subscriptionsService.createPayPalSubscription(
      this.requireTenantId(user),
      dto,
    );
  }

  @Post('paypal/activate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Valida y activa suscripcion PayPal Sandbox actualizando plan y cuotas del negocio',
  })
  activatePayPalSubscription(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ActivatePayPalSubscriptionDto,
  ) {
    return this.subscriptionsService.activatePayPalSubscription(
      this.requireTenantId(user),
      dto,
    );
  }

  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Cancela suscripcion actual y hace downgrade a FREE conservando todo el historial',
  })
  cancelSubscription(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CancelSubscriptionDto,
  ) {
    return this.subscriptionsService.cancelSubscription(
      this.requireTenantId(user),
      dto,
    );
  }
}
