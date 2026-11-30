import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import { RolesGuard } from '../../../core/guards/roles.guard.js';
import { TenantGuard } from '../../../core/security/tenant.guard.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { RequiresFeature } from '../../plans/decorators/index.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import { SendMessageResultDto } from '../dto/whatsapp.dto.js';
import {
  SyncTemplatesResponseDto,
  TestSendWhatsAppDto,
  UpsertWhatsAppChannelDto,
  WhatsAppChannelResponseDto,
} from '../dto/whatsapp-channel.dto.js';
import { WhatsAppChannelService } from '../services/whatsapp-channel.service.js';

@ApiTags('WhatsApp')
@ApiBearerAuth('access-token')
@UseGuards(TenantGuard, RolesGuard, PlanGuard)
@Roles(UserRole.OWNER)
@RequiresFeature('whatsapp_automation')
@Controller('whatsapp')
export class WhatsAppChannelController {
  constructor(
    private readonly whatsappChannelService: WhatsAppChannelService,
  ) {}

  @Get('channel')
  @ApiOperation({
    summary:
      'Obtiene configuracion actual del canal WhatsApp Business (sin exponer el token)',
  })
  @ApiOkResponse({ type: WhatsAppChannelResponseDto })
  getChannel(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<WhatsAppChannelResponseDto> {
    return this.whatsappChannelService.getChannel(this.requireTenantId(user));
  }

  @Put('channel')
  @ApiOperation({
    summary:
      'Registra o actualiza el canal WhatsApp Business verificando credenciales reales contra Meta Graph API',
  })
  @ApiOkResponse({ type: WhatsAppChannelResponseDto })
  upsertChannel(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertWhatsAppChannelDto,
    @Req() request: Request,
  ): Promise<WhatsAppChannelResponseDto> {
    return this.whatsappChannelService.upsertChannel(
      user,
      this.requireTenantId(user),
      dto,
      request.ip,
    );
  }

  @Post('templates/sync')
  @ApiOperation({
    summary:
      'Sincroniza plantillas reales desde Meta WABA y guarda sus estatus en templatesSyncedJson',
  })
  @ApiOkResponse({ type: SyncTemplatesResponseDto })
  syncTemplates(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SyncTemplatesResponseDto> {
    return this.whatsappChannelService.syncTemplates(this.requireTenantId(user));
  }

  @Post('test-send')
  @ApiOperation({
    summary:
      'Envia un mensaje real de prueba a un telefono autorizado usando Meta Cloud API',
  })
  @ApiOkResponse({ type: SendMessageResultDto })
  testSend(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TestSendWhatsAppDto,
  ): Promise<SendMessageResultDto> {
    return this.whatsappChannelService.sendTestMessage(
      this.requireTenantId(user),
      dto,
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
