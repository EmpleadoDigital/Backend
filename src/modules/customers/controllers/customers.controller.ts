import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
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
import { CheckQuota } from '../../plans/decorators/index.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import {
  CreateCustomerDto,
  CustomerQueryDto,
  CustomerResponseDto,
  CustomerTimelineResponseDto,
  PaginatedCustomersResponseDto,
  UpdateCustomerDto,
} from '../dto/customers.dto.js';
import { CustomersService } from '../services/customers.service.js';

@ApiTags('Customers')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard, PlanGuard)
@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary: 'Lista clientes del negocio con busqueda y filtro por etiqueta',
  })
  @ApiOkResponse({ type: PaginatedCustomersResponseDto })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: CustomerQueryDto,
  ): Promise<PaginatedCustomersResponseDto> {
    return this.customersService.list(this.requireTenantId(user), query);
  }

  @Get(':id/timeline')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary:
      'Obtiene el timeline unificado del cliente (citas, ventas, pagos y adeudo)',
  })
  @ApiOkResponse({ type: CustomerTimelineResponseDto })
  getTimeline(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<CustomerTimelineResponseDto> {
    return this.customersService.getTimeline(this.requireTenantId(user), id);
  }

  @Get(':id')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({ summary: 'Obtiene el detalle de un cliente' })
  @ApiOkResponse({ type: CustomerResponseDto })
  getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<CustomerResponseDto> {
    return this.customersService.getById(this.requireTenantId(user), id);
  }

  @Post()
  @Roles(UserRole.OWNER)
  @CheckQuota('customers')
  @ApiOperation({
    summary: 'Crea un cliente con telefono E.164 validando cuota del plan',
  })
  @ApiCreatedResponse({ type: CustomerResponseDto })
  @ApiConflictResponse({ description: 'Telefono ya registrado en el negocio' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCustomerDto,
  ): Promise<CustomerResponseDto> {
    return this.customersService.create(this.requireTenantId(user), dto);
  }

  @Patch(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Actualiza datos o etiquetas de un cliente' })
  @ApiOkResponse({ type: CustomerResponseDto })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateCustomerDto,
  ): Promise<CustomerResponseDto> {
    return this.customersService.update(this.requireTenantId(user), id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Elimina un cliente del directorio' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<{ deleted: true }> {
    return this.customersService.remove(this.requireTenantId(user), id);
  }

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new BadRequestException('Usuario sin negocio asociado');
    }
    return user.tenantId;
  }
}
