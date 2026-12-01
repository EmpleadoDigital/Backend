import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import { RolesGuard } from '../../../core/guards/roles.guard.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import {
  AdminSecurityLogsQueryDto,
  AdminTenantsQueryDto,
  AdminUpdateTenantDto,
} from '../dto/admin.dto.js';
import { SuperAdminTwoFactorGuard } from '../guards/super-admin-two-factor.guard.js';
import { AdminService } from '../services/admin.service.js';

@ApiTags('SuperAdmin')
@ApiBearerAuth('access-token')
@UseGuards(RolesGuard, SuperAdminTwoFactorGuard)
@Roles(UserRole.SUPER_ADMIN)
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('metrics')
  @ApiOperation({
    summary:
      'Metricas globales SaaS: negocios activos, MRR, churn, tokens Gemini y mensajes Meta',
  })
  getMetrics() {
    return this.adminService.getMetrics();
  }

  @Get('tenants')
  @ApiOperation({
    summary:
      'Listado paginado de negocios con filtros por plan, giro, estatus y busqueda',
  })
  listTenants(@Query() query: AdminTenantsQueryDto) {
    return this.adminService.listTenants(query);
  }

  @Patch('tenants/:id')
  @ApiOperation({
    summary:
      'Override administrativo de plan, suscripcion o isActive del negocio con bitacora de auditoria',
  })
  updateTenant(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AdminUpdateTenantDto,
    @Req() request: Request,
  ) {
    return this.adminService.updateTenantOverride({
      tenantId: id,
      actorUserId: user.userId,
      ipAddress: request.ip,
      dto,
    });
  }

  @Get('security-logs')
  @ApiOperation({
    summary:
      'Consulta paginada de SecurityAuditLog con filtros por evento, tenant, usuario y fechas',
  })
  listSecurityLogs(@Query() query: AdminSecurityLogsQueryDto) {
    return this.adminService.listSecurityLogs(query);
  }
}
