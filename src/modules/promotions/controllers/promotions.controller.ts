import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import { RolesGuard } from '../../../core/guards/roles.guard.js';
import { TenantGuard } from '../../../core/security/tenant.guard.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import {
  CreatePromotionDto,
  PreviewAudienceQueryDto,
  SendPromotionDto,
} from '../dto/promotions.dto.js';
import { PromotionsService } from '../services/promotions.service.js';

@ApiTags('Promotions')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard, PlanGuard)
@Roles(UserRole.OWNER)
@Controller('promotions')
export class PromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new BadRequestException(
        'La cuenta no tiene un negocio (tenant) asignado',
      );
    }
    return user.tenantId;
  }

  @Get()
  @ApiOperation({
    summary:
      'Lista campanas de promocion manuales y del Copiloto con regla ligada',
  })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.promotionsService.list(this.requireTenantId(user));
  }

  @Get('preview-audience')
  @ApiOperation({
    summary:
      'Previsualiza clientes filtrados por segmento (ALL, FREQUENT, INACTIVE, CUSTOM) o etiqueta',
  })
  previewAudience(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PreviewAudienceQueryDto,
  ) {
    return this.promotionsService.previewAudience(
      this.requireTenantId(user),
      query,
    );
  }

  @Post()
  @ApiOperation({
    summary:
      'Crea campana de promocion validando vigencia de la regla de descuento asociada',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePromotionDto,
  ) {
    return this.promotionsService.create(this.requireTenantId(user), dto);
  }

  @Post(':id/send')
  @ApiOperation({
    summary:
      'Envia promocion por WhatsApp (individual en BASIC o campana segmentada en PRO)',
  })
  sendCampaign(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: SendPromotionDto,
  ) {
    return this.promotionsService.sendCampaign(
      this.requireTenantId(user),
      id,
      dto,
    );
  }
}
