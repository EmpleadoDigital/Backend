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
import { DiscountScope, UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import { RolesGuard } from '../../../core/guards/roles.guard.js';
import { TenantGuard } from '../../../core/security/tenant.guard.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import {
  CreateDiscountRuleDto,
  DiscountRuleQueryDto,
  DiscountRuleResponseDto,
  UpdateDiscountRuleDto,
} from '../dto/discount-rules.dto.js';
import { DiscountRulesService } from '../services/discount-rules.service.js';

@ApiTags('Discount Rules')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard, PlanGuard)
@Controller('discount-rules')
export class DiscountRulesController {
  constructor(private readonly discountRulesService: DiscountRulesService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({ summary: 'Lista las reglas de descuento del negocio' })
  @ApiOkResponse({ type: [DiscountRuleResponseDto] })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: DiscountRuleQueryDto,
  ): Promise<DiscountRuleResponseDto[]> {
    return this.discountRulesService.list(this.requireTenantId(user), query);
  }

  @Get('active')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary: 'Lista reglas de descuento vigentes en este momento',
  })
  @ApiOkResponse({ type: [DiscountRuleResponseDto] })
  listActive(
    @CurrentUser() user: AuthenticatedUser,
    @Query('scope') scope?: DiscountScope,
  ): Promise<DiscountRuleResponseDto[]> {
    return this.discountRulesService.findActiveRulesForNow(
      this.requireTenantId(user),
      scope,
    );
  }

  @Get(':id')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({ summary: 'Obtiene el detalle de una regla de descuento' })
  @ApiOkResponse({ type: DiscountRuleResponseDto })
  getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<DiscountRuleResponseDto> {
    return this.discountRulesService.getById(this.requireTenantId(user), id);
  }

  @Post()
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Crea una regla de descuento con vigencia y alcance' })
  @ApiCreatedResponse({ type: DiscountRuleResponseDto })
  @ApiConflictResponse({ description: 'Codigo de descuento duplicado' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateDiscountRuleDto,
  ): Promise<DiscountRuleResponseDto> {
    return this.discountRulesService.create(this.requireTenantId(user), dto);
  }

  @Patch(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Actualiza una regla de descuento' })
  @ApiOkResponse({ type: DiscountRuleResponseDto })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateDiscountRuleDto,
  ): Promise<DiscountRuleResponseDto> {
    return this.discountRulesService.update(
      this.requireTenantId(user),
      id,
      dto,
    );
  }

  @Delete(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Desactiva una regla de descuento' })
  @ApiOkResponse({ type: DiscountRuleResponseDto })
  deactivate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<DiscountRuleResponseDto> {
    return this.discountRulesService.deactivate(this.requireTenantId(user), id);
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
