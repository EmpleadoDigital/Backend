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
import {
  ApiBearerAuth,
  ApiConflictResponse,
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
import {
  CompleteOnboardingDto,
  CompleteOnboardingResponseDto,
} from '../dto/onboarding.dto.js';
import type { BusinessTemplate } from '../entities/business-template.entity.js';
import { OnboardingService } from '../services/onboarding.service.js';

@ApiTags('Onboarding')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard)
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboardingService: OnboardingService) {}

  @Get('templates')
  @Roles(UserRole.OWNER, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Lista las plantillas configurables por giro de negocio',
  })
  @ApiOkResponse({ description: 'Catalogo de plantillas multi-giro' })
  getTemplates(): BusinessTemplate[] {
    return this.onboardingService.getTemplates();
  }

  @Post('complete')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.OWNER)
  @ApiOperation({
    summary:
      'Completa el onboarding inicial configurando giro, etiquetas, recursos y servicios',
  })
  @ApiOkResponse({ type: CompleteOnboardingResponseDto })
  @ApiConflictResponse({ description: 'El onboarding ya fue completado' })
  completeOnboarding(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CompleteOnboardingDto,
  ): Promise<CompleteOnboardingResponseDto> {
    if (!user.tenantId) {
      throw new BadRequestException('Usuario sin negocio asociado');
    }
    return this.onboardingService.completeOnboarding(user.tenantId, dto);
  }
}
