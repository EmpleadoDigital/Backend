import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import {
  MessageDeliveryStatus,
  MessageDirection,
  MessageType,
} from '@prisma/client';
import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { WhatsAppInboundBridgeService } from './whatsapp-inbound-bridge.service.js';
import { WhatsAppWebhookSignatureService } from './whatsapp-webhook-signature.service.js';
import { WhatsAppWebhookService } from './whatsapp-webhook.service.js';

describe('WhatsAppWebhookService & HMAC Signature', () => {
  const appSecret = 'meta-app-secret-test-123';
  const verifyToken = 'ed_wa_verify_token_test';

  const createFixture = () => {
    const repository = {
      findChannelByPhoneNumberId: vi.fn().mockResolvedValue({
        id: 'ch-1',
        tenantId: 'tenant-1',
        phoneNumberId: '1447061691832359',
        isActive: true,
      }),
      markWebhookVerified: vi.fn().mockResolvedValue(undefined),
      updateMessageDeliveryStatusByMetaId: vi.fn().mockResolvedValue(1),
      findMessageByMetaId: vi.fn().mockResolvedValue(null),
      findOrCreateCustomerByPhone: vi.fn().mockResolvedValue({
        id: 'cust-1',
        fullName: 'Carlos Ruiz',
        phone: '+525512345678',
      }),
      findOrCreateConversation: vi.fn().mockResolvedValue({
        id: 'conv-1',
        tenantId: 'tenant-1',
        customerId: 'cust-1',
      }),
      createMessageLog: vi.fn().mockResolvedValue({
        id: 'msg-log-in-1',
        createdAt: new Date('2026-11-30T06:00:00Z'),
      }),
      touchConversationInbound: vi.fn().mockResolvedValue(undefined),
    };

    const appConfig = {
      metaAppSecret: appSecret,
      metaVerifyToken: verifyToken,
    };

    const signatureService = new WhatsAppWebhookSignatureService(
      appConfig as never,
    );
    const realtimeService = { emitToTenant: vi.fn() };
    const inboundBridgeService = new WhatsAppInboundBridgeService();

    const webhookService = new WhatsAppWebhookService(
      repository as never,
      appConfig as never,
      signatureService,
      realtimeService as never,
      inboundBridgeService,
    );

    return {
      repository,
      signatureService,
      realtimeService,
      inboundBridgeService,
      webhookService,
    };
  };

  it('valida handshake GET de Meta con hub.verify_token', () => {
    const { webhookService } = createFixture();

    expect(
      webhookService.verifyHandshake('subscribe', verifyToken, '123456789'),
    ).toBe('123456789');

    expect(() =>
      webhookService.verifyHandshake('subscribe', 'wrong-token', '123456789'),
    ).toThrow(ForbiddenException);
  });

  it('verifica firma HMAC X-Hub-Signature-256 sobre rawBody y rechaza firmas invalidas con 401', () => {
    const { webhookService } = createFixture();
    const payload = { object: 'whatsapp_business_account', entry: [] };
    const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
    const validSig =
      'sha256=' + createHmac('sha256', appSecret).update(rawBody).digest('hex');

    expect(() =>
      webhookService.receiveWebhook(rawBody, 'sha256=invalida', payload),
    ).toThrow(UnauthorizedException);

    expect(
      webhookService.receiveWebhook(rawBody, validSig, payload),
    ).toEqual({ received: true });
  });

  it('resuelve tenant por phone_number_id, actualiza estatus, dedupea y despacha mensaje entrante', async () => {
    const {
      webhookService,
      repository,
      realtimeService,
      inboundBridgeService,
    } = createFixture();

    const bridgeSpy = vi.fn().mockResolvedValue(undefined);
    inboundBridgeService.registerInboundMessageHandler(bridgeSpy);

    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '1447061691832359' },
                contacts: [
                  {
                    wa_id: '525512345678',
                    profile: { name: 'Carlos Ruiz' },
                  },
                ],
                statuses: [
                  {
                    id: 'wamid.outbound.1',
                    status: 'read',
                    recipient_id: '525512345678',
                    timestamp: '1796018400',
                  },
                ],
                messages: [
                  {
                    id: 'wamid.inbound.1',
                    from: '525512345678',
                    timestamp: '1796018410',
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: { id: 'CONFIRMAR', title: 'Confirmar' },
                    },
                  },
                  {
                    id: 'wamid.inbound.dup',
                    from: '525512345678',
                    timestamp: '1796018415',
                    type: 'text',
                    text: { body: 'Duplicado' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    repository.findMessageByMetaId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'already-exists' });

    const stats = await webhookService.processWebhookPayload(payload);

    expect(stats).toEqual({
      statusesProcessed: 1,
      messagesProcessed: 1,
      duplicatesSkipped: 1,
    });
    expect(repository.markWebhookVerified).toHaveBeenCalledWith(
      '1447061691832359',
    );
    expect(repository.updateMessageDeliveryStatusByMetaId).toHaveBeenCalledWith(
      'tenant-1',
      'wamid.outbound.1',
      MessageDeliveryStatus.READ,
    );
    expect(repository.createMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        direction: MessageDirection.INBOUND,
        messageType: MessageType.INTERACTIVE,
        metaMessageId: 'wamid.inbound.1',
      }),
    );
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'tenant-1',
      'whatsapp:status_updated',
      expect.objectContaining({ deliveryStatus: MessageDeliveryStatus.READ }),
    );
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'tenant-1',
      'whatsapp:message',
      expect.objectContaining({ conversationId: 'conv-1' }),
    );
    expect(bridgeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        interactiveButtonId: 'CONFIRMAR',
      }),
    );
  });
});
