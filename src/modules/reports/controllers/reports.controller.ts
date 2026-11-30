import {
  Controller,
  ForbiddenException,
  Get,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { ReportsService } from '../services/reports.service.js';

@ApiTags('Reports')
@ApiBearerAuth()
@Roles(UserRole.OWNER)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new ForbiddenException('Se requiere un negocio asociado');
    }
    return user.tenantId;
  }

  @Get('operational')
  @ApiOperation({
    summary:
      'Consultar reporte operativo unificado en 4 vistas (confirmations, payments, promotions, summary)',
  })
  getOperational(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getOperationalReport(
      this.requireTenantId(user),
      from,
      to,
    );
  }

  @Get('kpis')
  @ApiOperation({
    summary: 'Consultar KPIs de validacion (30 dias) y analitica comercial',
  })
  getKpis(
    @CurrentUser() user: AuthenticatedUser,
    @Query('days') days?: string,
  ) {
    const parsedDays = days ? Number(days) : 30;
    return this.reportsService.getKpis(
      this.requireTenantId(user),
      Number.isFinite(parsedDays) ? parsedDays : 30,
    );
  }
}
