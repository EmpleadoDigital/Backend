import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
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
  CheckQuota,
  RequiresFeature,
} from '../../plans/decorators/index.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import {
  CreateResourceDto,
  CreateStaffUserDto,
  ResourceResponseDto,
  StaffUserResponseDto,
  UpdateResourceDto,
  UpdateResourceHoursDto,
} from '../dto/resources.dto.js';
import { ResourcesService } from '../services/resources.service.js';

@ApiTags('Resources')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard, PlanGuard)
@Controller('resources')
export class ResourcesController {
  constructor(private readonly resourcesService: ResourcesService) {}

  @Get('staff')
  @Roles(UserRole.OWNER)
  @RequiresFeature('multi_user')
  @ApiOperation({
    summary: 'Lista colaboradores STAFF del negocio (Plan Pro)',
  })
  @ApiOkResponse({ type: [StaffUserResponseDto] })
  listStaff(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<StaffUserResponseDto[]> {
    return this.resourcesService.listStaff(this.requireTenantId(user));
  }

  @Post('staff')
  @Roles(UserRole.OWNER)
  @RequiresFeature('multi_user')
  @CheckQuota('users')
  @ApiOperation({
    summary:
      'Crea una cuenta local STAFF (Argon2id) y la vincula opcionalmente a un recurso (Plan Pro)',
  })
  @ApiCreatedResponse({ type: StaffUserResponseDto })
  createStaff(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateStaffUserDto,
  ): Promise<StaffUserResponseDto> {
    return this.resourcesService.createStaff(this.requireTenantId(user), dto);
  }

  @Get()
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean })
  @ApiOperation({
    summary:
      'Lista recursos reservables del negocio (STAFF solo visualiza su recurso asignado)',
  })
  @ApiOkResponse({ type: [ResourceResponseDto] })
  listResources(
    @CurrentUser() user: AuthenticatedUser,
    @Query('includeInactive') includeInactive?: string,
  ): Promise<ResourceResponseDto[]> {
    return this.resourcesService.listResources(
      user,
      this.requireTenantId(user),
      includeInactive === 'true',
    );
  }

  @Post()
  @Roles(UserRole.OWNER)
  @CheckQuota('resources')
  @ApiOperation({ summary: 'Crea un recurso reservable respetando cuota del plan' })
  @ApiCreatedResponse({ type: ResourceResponseDto })
  createResource(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateResourceDto,
  ): Promise<ResourceResponseDto> {
    return this.resourcesService.createResource(
      this.requireTenantId(user),
      dto,
    );
  }

  @Patch(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Actualiza datos de un recurso reservable' })
  @ApiOkResponse({ type: ResourceResponseDto })
  updateResource(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateResourceDto,
  ): Promise<ResourceResponseDto> {
    return this.resourcesService.updateResource(
      this.requireTenantId(user),
      id,
      dto,
    );
  }

  @Put(':id/hours')
  @Roles(UserRole.OWNER)
  @ApiOperation({
    summary: 'Actualiza los bloques horarios semanales (lunes a domingo) del recurso',
  })
  @ApiOkResponse({ type: ResourceResponseDto })
  updateHours(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateResourceHoursDto,
  ): Promise<ResourceResponseDto> {
    return this.resourcesService.updateHours(
      this.requireTenantId(user),
      id,
      dto,
    );
  }

  @Delete(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Desactiva logicamente un recurso reservable' })
  @ApiOkResponse({ type: ResourceResponseDto })
  deactivateResource(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ResourceResponseDto> {
    return this.resourcesService.deactivateResource(
      this.requireTenantId(user),
      id,
    );
  }

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new BadRequestException('Usuario sin negocio asociado');
    }
    return user.tenantId;
  }
}
