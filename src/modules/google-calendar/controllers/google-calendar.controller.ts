import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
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
import { RequiresFeature } from '../../plans/decorators/index.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import {
  AuthUrlQueryDto,
  AuthUrlResponseDto,
  GoogleCalendarConnectionResponseDto,
  GoogleCalendarSyncResultDto,
  SyncCalendarDto,
} from '../dto/google-calendar.dto.js';
import { GoogleCalendarService } from '../services/google-calendar.service.js';

@ApiTags('Google Calendar')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard, PlanGuard)
@Controller('integrations/google-calendar')
export class GoogleCalendarController {
  constructor(
    private readonly googleCalendarService: GoogleCalendarService,
  ) {}

  @Get('auth-url')
  @Roles(UserRole.OWNER)
  @RequiresFeature('google_calendar')
  @ApiOperation({
    summary:
      'Genera URL de autorizacion OAuth2 para conectar Google Calendar',
  })
  @ApiOkResponse({ type: AuthUrlResponseDto })
  getAuthUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: AuthUrlQueryDto,
  ): Promise<AuthUrlResponseDto> {
    return this.googleCalendarService.getAuthUrl(
      this.requireTenantId(user),
      user.userId,
      query.resourceId,
    );
  }

  @Get('connections')
  @Roles(UserRole.OWNER)
  @RequiresFeature('google_calendar')
  @ApiOperation({
    summary: 'Lista las conexiones de Google Calendar del negocio',
  })
  @ApiOkResponse({ type: [GoogleCalendarConnectionResponseDto] })
  listConnections(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<GoogleCalendarConnectionResponseDto[]> {
    return this.googleCalendarService.listConnections(
      this.requireTenantId(user),
    );
  }

  @Delete('connections/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles(UserRole.OWNER)
  @RequiresFeature('google_calendar')
  @ApiOperation({ summary: 'Desconecta una integracion de Google Calendar' })
  @ApiNoContentResponse()
  async disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.googleCalendarService.disconnect(this.requireTenantId(user), id);
  }

  @Post('sync')
  @Roles(UserRole.OWNER)
  @RequiresFeature('google_calendar')
  @ApiOperation({
    summary:
      'Ejecuta sincronizacion incremental manual contra Google Calendar API v3',
  })
  @ApiOkResponse({ type: GoogleCalendarSyncResultDto })
  sync(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SyncCalendarDto,
  ): Promise<GoogleCalendarSyncResultDto> {
    return this.googleCalendarService.syncConnection(
      this.requireTenantId(user),
      dto.connectionId,
    );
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
