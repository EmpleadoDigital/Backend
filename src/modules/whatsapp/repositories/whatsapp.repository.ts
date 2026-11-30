import { Injectable } from '@nestjs/common';
import {
  type Conversation,
  type Customer,
  MessageDeliveryStatus,
  MessageDirection,
  type MessageLog,
  MessageType,
  type WhatsAppChannel,
} from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

@Injectable()
export class WhatsAppRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findChannelByTenant(tenantId: string): Promise<WhatsAppChannel | null> {
    return this.prisma.whatsAppChannel.findFirst({
      where: { tenantId },
    });
  }

  async findActiveChannelByTenant(
    tenantId: string,
  ): Promise<WhatsAppChannel | null> {
    return this.prisma.whatsAppChannel.findFirst({
      where: { tenantId, isActive: true },
    });
  }

  async findOrCreateCustomerByPhone(
    tenantId: string,
    phoneE164: string,
    fallbackName?: string,
  ): Promise<Customer> {
    const existing = await this.prisma.customer.findFirst({
      where: { tenantId, phone: phoneE164 },
    });
    if (existing) {
      return existing;
    }

    return this.prisma.customer.create({
      data: {
        tenantId,
        phone: phoneE164,
        fullName: fallbackName?.trim() || `Cliente ${phoneE164}`,
        tags: [],
      },
    });
  }

  async findOrCreateConversation(
    tenantId: string,
    customerId: string,
  ): Promise<Conversation> {
    const existing = await this.prisma.conversation.findFirst({
      where: { tenantId, customerId },
    });
    if (existing) {
      return existing;
    }

    return this.prisma.conversation.create({
      data: {
        tenantId,
        customerId,
      },
    });
  }

  async touchConversationOutbound(
    tenantId: string,
    conversationId: string,
    sentAt: Date,
  ): Promise<void> {
    await this.prisma.conversation.updateMany({
      where: { id: conversationId, tenantId },
      data: { lastMessageAt: sentAt },
    });
  }

  async createMessageLog(data: {
    tenantId: string;
    conversationId: string;
    direction: MessageDirection;
    messageType: MessageType;
    body: string;
    metaMessageId?: string | null;
    deliveryStatus?: MessageDeliveryStatus;
  }): Promise<MessageLog> {
    return this.prisma.messageLog.create({
      data: {
        tenantId: data.tenantId,
        conversationId: data.conversationId,
        direction: data.direction,
        messageType: data.messageType,
        body: data.body,
        metaMessageId: data.metaMessageId ?? null,
        deliveryStatus: data.deliveryStatus ?? MessageDeliveryStatus.SENT,
      },
    });
  }
}
