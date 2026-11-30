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
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import { RolesGuard } from '../../../core/guards/roles.guard.js';
import { TenantGuard } from '../../../core/security/tenant.guard.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import {
  CreateServiceDto,
  ServiceResponseDto,
  UpdateServiceDto,
} from '../dto/services.dto.js';
import { ServicesService } from '../services/services.service.js';

@ApiTags('Services')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard)
@Controller('services')
export class ServicesController {
  constructor(private readonly servicesService: ServicesService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiQuery({ name: 'active', required: false, type: Boolean })
  @ApiOperation({ summary: 'Lista el catalogo de servicios del negocio' })
  @ApiOkResponse({ type: [ServiceResponseDto] })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('active') active?: string,
  ): Promise<ServiceResponseDto[]> {
    const activeFilter =
      active === 'true' ? true : active === 'false' ? false : undefined;
    return this.servicesService.list(this.requireTenantId(user), activeFilter);
  }

  @Get(':id')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({ summary: 'Obtiene el detalle de un servicio' })
  @ApiOkResponse({ type: ServiceResponseDto })
  getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ServiceResponseDto> {
    return this.servicesService.getById(this.requireTenantId(user), id);
  }

  @Post()
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Crea un servicio en el catalogo del negocio' })
  @ApiCreatedResponse({ type: ServiceResponseDto })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateServiceDto,
  ): Promise<ServiceResponseDto> {
    return this.servicesService.create(this.requireTenantId(user), dto);
  }

  @Patch(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Actualiza un servicio existente' })
  @ApiOkResponse({ type: ServiceResponseDto })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateServiceDto,
  ): Promise<ServiceResponseDto> {
    return this.servicesService.update(this.requireTenantId(user), id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({
    summary: 'Desactiva logicamente un servicio si no tiene citas futuras activas',
  })
  @ApiOkResponse({ type: ServiceResponseDto })
  @ApiConflictResponse({ description: 'Servicio con citas futuras activas' })
  deactivate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ServiceResponseDto> {
    return this.servicesService.deactivate(this.requireTenantId(user), id);
  }

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new BadRequestException('Usuario sin negocio asociado');
    }
    return user.tenantId;
  }
}
