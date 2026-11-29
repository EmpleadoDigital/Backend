import {
  Controller,
  Get,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Public } from '../../../core/decorators/public.decorator.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import {
  PlanDefinitionDto,
  PlanUsageResponseDto,
} from '../dto/plans.dto.js';
import { PlansService } from '../services/plans.service.js';

@ApiTags('Plans')
@Controller('plans')
export class PlansController {
  constructor(private readonly plansService: PlansService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Lista publica de los 3 planes SaaS (FREE, BASIC, PRO) con precios y caracteristicas',
  })
  @ApiOkResponse({ type: [PlanDefinitionDto] })
  getPlans(): Promise<PlanDefinitionDto[]> {
    return this.plansService.getPlans();
  }

  @Get('usage')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary:
      'Obtiene el consumo real y limites de cuotas del negocio en el periodo de facturacion actual',
  })
  @ApiOkResponse({ type: PlanUsageResponseDto })
  @ApiUnauthorizedResponse({ description: 'No autenticado o sin negocio asociado' })
  getUsage(
    @CurrentUser() user: AuthenticatedUser,
    @Query('tenantId') tenantIdQuery?: string,
  ): Promise<PlanUsageResponseDto> {
    const targetTenantId =
      user.role === 'SUPER_ADMIN' && tenantIdQuery
        ? tenantIdQuery
        : user.tenantId;

    if (!targetTenantId) {
      throw new UnauthorizedException(
        'No se encontro un tenantId asociado para consultar el uso del plan',
      );
    }

    return this.plansService.getTenantUsage(targetTenantId);
  }
}
