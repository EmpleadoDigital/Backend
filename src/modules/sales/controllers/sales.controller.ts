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
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import { RolesGuard } from '../../../core/guards/roles.guard.js';
import { TenantGuard } from '../../../core/security/tenant.guard.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import {
  CreateSaleDto,
  PaginatedSalesResponseDto,
  SaleQueryDto,
  SaleResponseDto,
  SalesSummaryQueryDto,
  SalesSummaryResponseDto,
} from '../dto/sales.dto.js';
import { SalesService } from '../services/sales.service.js';

@ApiTags('Sales')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard, PlanGuard)
@Controller('sales')
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary: 'Lista ventas registradas con filtros de fecha y metodo de pago',
  })
  @ApiOkResponse({ type: PaginatedSalesResponseDto })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: SaleQueryDto,
  ): Promise<PaginatedSalesResponseDto> {
    return this.salesService.list(this.requireTenantId(user), query);
  }

  @Get('summary')
  @Roles(UserRole.OWNER)
  @ApiOperation({
    summary:
      'Obtiene resumen de ventas e ingresos por periodo (productos, servicios, margen y top productos)',
  })
  @ApiOkResponse({ type: SalesSummaryResponseDto })
  getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: SalesSummaryQueryDto,
  ): Promise<SalesSummaryResponseDto> {
    return this.salesService.getSummary(this.requireTenantId(user), query);
  }

  @Get(':id')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({ summary: 'Obtiene el detalle de una venta' })
  @ApiOkResponse({ type: SaleResponseDto })
  getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<SaleResponseDto> {
    return this.salesService.getById(this.requireTenantId(user), id);
  }

  @Post()
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary:
      'Registra venta atomica con descuento de stock, regla de descuento y margen de utilidad',
  })
  @ApiCreatedResponse({ type: SaleResponseDto })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateSaleDto,
  ): Promise<SaleResponseDto> {
    return this.salesService.create(this.requireTenantId(user), dto);
  }

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new BadRequestException(
        'La cuenta no tiene un negocio (tenant) asignado',
      );
    }
    return user.tenantId;
  }
}
