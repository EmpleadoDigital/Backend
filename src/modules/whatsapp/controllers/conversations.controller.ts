import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../../core/decorators/current-user.decorator.js';
import { Roles } from '../../../core/decorators/roles.decorator.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { RequiresFeature } from '../../plans/decorators/index.js';
import { PlanGuard } from '../../plans/guards/plan.guard.js';
import {
  ListConversationsQueryDto,
  ReplyConversationDto,
} from '../dto/conversations.dto.js';
import { ConversationsService } from '../services/conversations.service.js';

@ApiTags('WhatsApp Conversations')
@ApiBearerAuth()
@UseGuards(PlanGuard)
@RequiresFeature('whatsapp_automation')
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversationsService: ConversationsService) {}

  private requireTenantId(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new ForbiddenException('Se requiere un negocio asociado');
    }
    return user.tenantId;
  }

  @Get()
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary:
      'Listar conversaciones de WhatsApp ordenadas por ultimo mensaje con estado de ventana 24h',
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListConversationsQueryDto,
  ) {
    return this.conversationsService.listConversations(
      this.requireTenantId(user),
      user,
      query,
    );
  }

  @Get(':id/messages')
  @Roles(UserRole.OWNER, UserRole.STAFF)
  @ApiOperation({
    summary: 'Obtener historial de mensajes de una conversacion y limpiar no leidos',
  })
  getMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') conversationId: string,
  ) {
    return this.conversationsService.getMessages(
      this.requireTenantId(user),
      user,
      conversationId,
    );
  }

  @Post(':id/reply')
  @Roles(UserRole.OWNER)
  @ApiOperation({
    summary: 'Enviar respuesta manual desde el inbox web por Meta Cloud API',
  })
  reply(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') conversationId: string,
    @Body() dto: ReplyConversationDto,
  ) {
    return this.conversationsService.reply(
      this.requireTenantId(user),
      conversationId,
      dto,
    );
  }

  @Patch(':id/resume-ai')
  @Roles(UserRole.OWNER)
  @ApiOperation({
    summary: 'Reactivar automatizacion IA en una conversacion escalada',
  })
  resumeAi(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') conversationId: string,
  ) {
    return this.conversationsService.resumeAi(
      this.requireTenantId(user),
      conversationId,
    );
  }
}
