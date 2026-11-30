import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import type {
  ListConversationsQueryDto,
  ReplyConversationDto,
} from '../dto/conversations.dto.js';
import { ConversationsRepository } from '../repositories/conversations.repository.js';
import { MetaCloudApiService } from './meta-cloud-api.service.js';

const WINDOW_24H_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class ConversationsService {
  constructor(
    private readonly conversationsRepo: ConversationsRepository,
    private readonly metaCloudApi: MetaCloudApiService,
  ) {}

  private computeWindow24hOpen(lastInboundAt: Date | null): boolean {
    if (!lastInboundAt) return false;
    return Date.now() - lastInboundAt.getTime() <= WINDOW_24H_MS;
  }

  async listConversations(
    tenantId: string,
    user: AuthenticatedUser,
    query: ListConversationsQueryDto,
  ) {
    const staffUserId =
      user.role === UserRole.STAFF ? user.userId : undefined;
    const rows = await this.conversationsRepo.listConversations({
      tenantId,
      escalatedOnly: query.escalatedOnly,
      staffUserId,
    });

    return rows.map((c) => ({
      id: c.id,
      tenantId: c.tenantId,
      customerId: c.customerId,
      customer: c.customer,
      lastMessageAt: c.lastMessageAt,
      lastInboundAt: c.lastInboundAt,
      isWindow24hOpen: this.computeWindow24hOpen(c.lastInboundAt),
      automationPaused: c.automationPaused,
      escalationReason: c.escalationReason,
      unreadCount: c.unreadCount,
      lastMessage: c.messages[0] ?? null,
    }));
  }

  async getMessages(
    tenantId: string,
    user: AuthenticatedUser,
    conversationId: string,
  ) {
    const staffUserId =
      user.role === UserRole.STAFF ? user.userId : undefined;
    const conversation = await this.conversationsRepo.findConversationById(
      tenantId,
      conversationId,
      staffUserId,
    );
    if (!conversation) {
      throw new NotFoundException('Conversacion no encontrada');
    }

    const messages = await this.conversationsRepo.getMessagesAndResetUnread(
      tenantId,
      conversationId,
    );

    return {
      conversation: {
        ...conversation,
        isWindow24hOpen: this.computeWindow24hOpen(conversation.lastInboundAt),
      },
      messages,
    };
  }

  async reply(
    tenantId: string,
    conversationId: string,
    dto: ReplyConversationDto,
  ) {
    const conversation = await this.conversationsRepo.findConversationById(
      tenantId,
      conversationId,
    );
    if (!conversation) {
      throw new NotFoundException('Conversacion no encontrada');
    }

    const isWindowOpen = this.computeWindow24hOpen(conversation.lastInboundAt);

    if (dto.templateName?.trim()) {
      return this.metaCloudApi.sendTemplate(tenantId, {
        to: conversation.customer.phone,
        templateName: dto.templateName.trim(),
        bodyParameters: dto.bodyParameters,
      });
    }

    if (!dto.text?.trim()) {
      throw new BadRequestException(
        'Debes enviar un mensaje de texto o seleccionar una plantilla oficial',
      );
    }

    if (!isWindowOpen) {
      throw new BadRequestException(
        'La ventana de 24 horas expiro; debes enviar una plantilla oficial aprobada por Meta',
      );
    }

    return this.metaCloudApi.sendText(
      tenantId,
      {
        to: conversation.customer.phone,
        text: dto.text.trim(),
      },
      { enforce24hWindow: true },
    );
  }

  async resumeAi(tenantId: string, conversationId: string) {
    const conversation = await this.conversationsRepo.findConversationById(
      tenantId,
      conversationId,
    );
    if (!conversation) {
      throw new NotFoundException('Conversacion no encontrada');
    }

    const updated = await this.conversationsRepo.resumeAi(
      tenantId,
      conversationId,
    );
    return {
      ...updated,
      isWindow24hOpen: this.computeWindow24hOpen(
        updated?.lastInboundAt ?? null,
      ),
    };
  }
}
