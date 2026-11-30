import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  MessageDeliveryStatus,
  MessageDirection,
  MessageType,
} from '@prisma/client';
import { timingSafeEqual } from 'node:crypto';
import { AppConfigService } from '../../../core/config/app-config.service.js';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import { normalizePhoneE164 } from '../../customers/utils/phone-e164.util.js';
import type {
  MetaWebhookChangeValue,
  MetaWebhookMessage,
  MetaWebhookPayload,
  MetaWebhookStatus,
} from '../entities/whatsapp.types.js';
import { WhatsAppRepository } from '../repositories/whatsapp.repository.js';
import { WhatsAppInboundBridgeService } from './whatsapp-inbound-bridge.service.js';
import { WhatsAppWebhookSignatureService } from './whatsapp-webhook-signature.service.js';

@Injectable()
export class WhatsAppWebhookService {
  private readonly logger = new Logger(WhatsAppWebhookService.name);

  constructor(
    private readonly repository: WhatsAppRepository,
    private readonly appConfig: AppConfigService,
    private readonly signatureService: WhatsAppWebhookSignatureService,
    private readonly realtimeService: RealtimeService,
    private readonly inboundBridgeService: WhatsAppInboundBridgeService,
  ) {}

  verifyHandshake(
    mode?: string,
    verifyToken?: string,
    challenge?: string,
  ): string {
    const expectedToken = this.appConfig.metaVerifyToken;
    if (!expectedToken) {
      throw new ServiceUnavailableException(
        'META_VERIFY_TOKEN no configurado en el entorno',
      );
    }

    if (mode !== 'subscribe' || !verifyToken || !challenge) {
      throw new ForbiddenException(
        'Parametros de verificacion webhook Meta invalidos',
      );
    }

    const providedBuf = Buffer.from(verifyToken, 'utf8');
    const expectedBuf = Buffer.from(expectedToken, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new ForbiddenException('META_VERIFY_TOKEN no coincide');
    }

    return challenge;
  }

  receiveWebhook(
    rawBody: Buffer | undefined,
    signatureHeader: string | undefined,
    payload: MetaWebhookPayload,
  ): { received: true } {
    this.signatureService.verifySignature(rawBody, signatureHeader);

    setImmediate(() => {
      void this.processWebhookPayload(payload).catch((error: unknown) => {
        const msg =
          error instanceof Error ? error.message : 'Error desconocido';
        this.logger.error(`Error procesando webhook Meta WhatsApp: ${msg}`);
      });
    });

    return { received: true };
  }

  async processWebhookPayload(payload: MetaWebhookPayload): Promise<{
    statusesProcessed: number;
    messagesProcessed: number;
    duplicatesSkipped: number;
  }> {
    let statusesProcessed = 0;
    let messagesProcessed = 0;
    let duplicatesSkipped = 0;

    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field !== 'messages' || !change.value) {
          continue;
        }

        const value = change.value;
        const phoneNumberId = value.metadata?.phone_number_id;
        if (!phoneNumberId) {
          continue;
        }

        const channel =
          await this.repository.findChannelByPhoneNumberId(phoneNumberId);
        if (!channel || !channel.isActive) {
          this.logger.warn(
            `Webhook ignorado para phone_number_id=${phoneNumberId}: canal no registrado o inactivo`,
          );
          continue;
        }

        await this.repository.markWebhookVerified(phoneNumberId);

        for (const statusItem of value.statuses ?? []) {
          const updated = await this.handleStatusEvent(
            channel.tenantId,
            statusItem,
          );
          if (updated) {
            statusesProcessed += 1;
          }
        }

        for (const messageItem of value.messages ?? []) {
          const outcome = await this.handleInboundMessage(
            channel.tenantId,
            value,
            messageItem,
          );
          if (outcome === 'processed') {
            messagesProcessed += 1;
          } else if (outcome === 'duplicate') {
            duplicatesSkipped += 1;
          }
        }
      }
    }

    return { statusesProcessed, messagesProcessed, duplicatesSkipped };
  }

  private async handleStatusEvent(
    tenantId: string,
    statusItem: MetaWebhookStatus,
  ): Promise<boolean> {
    if (!statusItem.id || !statusItem.status) {
      return false;
    }

    const mappedStatus = this.mapMetaDeliveryStatus(statusItem.status);
    if (!mappedStatus) {
      return false;
    }

    const updatedCount =
      await this.repository.updateMessageDeliveryStatusByMetaId(
        tenantId,
        statusItem.id,
        mappedStatus,
      );

    if (updatedCount > 0) {
      this.realtimeService.emitToTenant(
        tenantId,
        REALTIME_EVENTS.WHATSAPP_STATUS_UPDATED,
        {
          metaMessageId: statusItem.id,
          deliveryStatus: mappedStatus,
          recipientId: statusItem.recipient_id ?? null,
          timestamp: statusItem.timestamp ?? null,
        },
      );
      return true;
    }

    return false;
  }

  private async handleInboundMessage(
    tenantId: string,
    value: MetaWebhookChangeValue,
    msg: MetaWebhookMessage,
  ): Promise<'processed' | 'duplicate' | 'ignored'> {
    if (!msg.id || !msg.from) {
      return 'ignored';
    }

    const existing = await this.repository.findMessageByMetaId(msg.id);
    if (existing) {
      return 'duplicate';
    }

    const phoneE164 = normalizePhoneE164(msg.from);
    const contactName = value.contacts?.find(
      (c) => c.wa_id === msg.from,
    )?.profile?.name;

    const customer = await this.repository.findOrCreateCustomerByPhone(
      tenantId,
      phoneE164,
      contactName,
    );
    const conversation = await this.repository.findOrCreateConversation(
      tenantId,
      customer.id,
    );

    const { messageType, body, interactiveButtonId } =
      this.extractMessageContent(msg);
    const receivedAt = msg.timestamp
      ? new Date(Number(msg.timestamp) * 1000)
      : new Date();

    const log = await this.repository.createMessageLog({
      tenantId,
      conversationId: conversation.id,
      direction: MessageDirection.INBOUND,
      messageType,
      body,
      metaMessageId: msg.id,
      deliveryStatus: MessageDeliveryStatus.DELIVERED,
    });

    await this.repository.touchConversationInbound(
      tenantId,
      conversation.id,
      receivedAt,
    );

    this.realtimeService.emitToTenant(
      tenantId,
      REALTIME_EVENTS.WHATSAPP_MESSAGE,
      {
        conversationId: conversation.id,
        customerId: customer.id,
        customerName: customer.fullName,
        customerPhone: customer.phone,
        message: {
          id: log.id,
          metaMessageId: msg.id,
          direction: MessageDirection.INBOUND,
          messageType,
          body,
          interactiveButtonId,
          createdAt: log.createdAt,
        },
      },
    );

    await this.inboundBridgeService.dispatchInboundMessage({
      tenantId,
      conversationId: conversation.id,
      customerId: customer.id,
      customerPhoneE164: phoneE164,
      messageLogId: log.id,
      metaMessageId: msg.id,
      rawType: msg.type ?? 'text',
      body,
      interactiveButtonId,
      receivedAt,
    });

    return 'processed';
  }

  private mapMetaDeliveryStatus(raw: string): MessageDeliveryStatus | null {
    switch (raw.toLowerCase()) {
      case 'sent':
        return MessageDeliveryStatus.SENT;
      case 'delivered':
        return MessageDeliveryStatus.DELIVERED;
      case 'read':
        return MessageDeliveryStatus.READ;
      case 'failed':
        return MessageDeliveryStatus.FAILED;
      default:
        return null;
    }
  }

  private extractMessageContent(msg: MetaWebhookMessage): {
    messageType: MessageType;
    body: string;
    interactiveButtonId: string | null;
  } {
    if (msg.type === 'interactive' && msg.interactive) {
      const reply =
        msg.interactive.button_reply ?? msg.interactive.list_reply;
      return {
        messageType: MessageType.INTERACTIVE,
        body: reply?.title ?? reply?.id ?? '[interactive]',
        interactiveButtonId: reply?.id ?? null,
      };
    }

    if (msg.type === 'button' && msg.button) {
      return {
        messageType: MessageType.INTERACTIVE,
        body: msg.button.text ?? msg.button.payload ?? '[button]',
        interactiveButtonId: msg.button.payload ?? msg.button.text ?? null,
      };
    }

    if (msg.type === 'location' && msg.location) {
      return {
        messageType: MessageType.LOCATION,
        body: `[location] ${msg.location.name ?? ''} (${msg.location.latitude ?? ''}, ${msg.location.longitude ?? ''})`.trim(),
        interactiveButtonId: null,
      };
    }

    return {
      messageType: MessageType.TEXT,
      body: msg.text?.body?.trim() || `[${msg.type ?? 'text'}]`,
      interactiveButtonId: null,
    };
  }
}
