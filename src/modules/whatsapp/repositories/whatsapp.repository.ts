import { Injectable } from '@nestjs/common';
import {
  type Conversation,
  type Customer,
  MessageDeliveryStatus,
  MessageDirection,
  type MessageLog,
  MessageType,
  type Prisma,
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

  async findChannelByPhoneNumberId(
    phoneNumberId: string,
  ): Promise<WhatsAppChannel | null> {
    return this.prisma.whatsAppChannel.findFirst({
      where: { phoneNumberId },
    });
  }

  async upsertChannel(params: {
    tenantId: string;
    phoneNumberId: string;
    wabaId: string;
    displayPhone: string;
    encryptedAccessToken: string;
    isActive: boolean;
  }): Promise<WhatsAppChannel> {
    const existing = await this.findChannelByTenant(params.tenantId);
    if (existing) {
      return this.prisma.whatsAppChannel.update({
        where: { id: existing.id },
        data: {
          phoneNumberId: params.phoneNumberId,
          wabaId: params.wabaId,
          displayPhone: params.displayPhone,
          encryptedAccessToken: params.encryptedAccessToken,
          isActive: params.isActive,
        },
      });
    }

    return this.prisma.whatsAppChannel.create({
      data: {
        tenantId: params.tenantId,
        phoneNumberId: params.phoneNumberId,
        wabaId: params.wabaId,
        displayPhone: params.displayPhone,
        encryptedAccessToken: params.encryptedAccessToken,
        isActive: params.isActive,
      },
    });
  }

  async updateSyncedTemplates(
    tenantId: string,
    templatesSyncedJson: Prisma.InputJsonValue,
  ): Promise<WhatsAppChannel> {
    await this.prisma.whatsAppChannel.updateMany({
      where: { tenantId },
      data: { templatesSyncedJson },
    });
    const updated = await this.findChannelByTenant(tenantId);
    if (!updated) {
      throw new Error('Canal WhatsApp no encontrado tras actualizar plantillas');
    }
    return updated;
  }

  async markWebhookVerified(phoneNumberId: string): Promise<void> {
    await this.prisma.whatsAppChannel.updateMany({
      where: { phoneNumberId, webhookVerified: false },
      data: { webhookVerified: true },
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

  async touchConversationInbound(
    tenantId: string,
    conversationId: string,
    receivedAt: Date,
  ): Promise<void> {
    await this.prisma.conversation.updateMany({
      where: { id: conversationId, tenantId },
      data: {
        lastMessageAt: receivedAt,
        lastInboundAt: receivedAt,
        unreadCount: { increment: 1 },
      },
    });
  }

  async findMessageByMetaId(metaMessageId: string): Promise<MessageLog | null> {
    return this.prisma.messageLog.findFirst({
      where: { metaMessageId },
    });
  }

  async updateMessageDeliveryStatusByMetaId(
    tenantId: string,
    metaMessageId: string,
    deliveryStatus: MessageDeliveryStatus,
  ): Promise<number> {
    const res = await this.prisma.messageLog.updateMany({
      where: { tenantId, metaMessageId },
      data: { deliveryStatus },
    });
    return res.count;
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
