import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

@Injectable()
export class ConversationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listConversations(params: {
    tenantId: string;
    escalatedOnly?: boolean;
    staffUserId?: string;
  }) {
    return this.prisma.conversation.findMany({
      where: {
        tenantId: params.tenantId,
        ...(params.escalatedOnly ? { automationPaused: true } : {}),
        ...(params.staffUserId
          ? {
              customer: {
                appointments: {
                  some: {
                    resource: { userId: params.staffUserId },
                  },
                },
              },
            }
          : {}),
      },
      include: {
        customer: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            tags: true,
          },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
      take: 100,
    });
  }

  async findConversationById(
    tenantId: string,
    conversationId: string,
    staffUserId?: string,
  ) {
    return this.prisma.conversation.findFirst({
      where: {
        id: conversationId,
        tenantId,
        ...(staffUserId
          ? {
              customer: {
                appointments: {
                  some: {
                    resource: { userId: staffUserId },
                  },
                },
              },
            }
          : {}),
      },
      include: {
        customer: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            tags: true,
          },
        },
      },
    });
  }

  async getMessagesAndResetUnread(tenantId: string, conversationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const messages = await tx.messageLog.findMany({
        where: { tenantId, conversationId },
        orderBy: { createdAt: 'asc' },
        take: 200,
      });

      await tx.conversation.updateMany({
        where: { id: conversationId, tenantId },
        data: { unreadCount: 0 },
      });

      return messages;
    });
  }

  async resumeAi(tenantId: string, conversationId: string) {
    await this.prisma.conversation.updateMany({
      where: { id: conversationId, tenantId },
      data: {
        automationPaused: false,
        escalationReason: null,
      },
    });

    return this.findConversationById(tenantId, conversationId);
  }
}
