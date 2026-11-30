import { Module } from '@nestjs/common';
import { WhatsAppChannelController } from './controllers/whatsapp-channel.controller.js';
import { WhatsAppWebhookController } from './controllers/whatsapp-webhook.controller.js';
import { WhatsAppRepository } from './repositories/whatsapp.repository.js';
import { MetaCloudApiService } from './services/meta-cloud-api.service.js';
import { WhatsAppChannelService } from './services/whatsapp-channel.service.js';
import { WhatsAppInboundBridgeService } from './services/whatsapp-inbound-bridge.service.js';
import { WhatsAppWebhookSignatureService } from './services/whatsapp-webhook-signature.service.js';
import { WhatsAppWebhookService } from './services/whatsapp-webhook.service.js';

@Module({
  controllers: [WhatsAppChannelController, WhatsAppWebhookController],
  providers: [
    WhatsAppRepository,
    MetaCloudApiService,
    WhatsAppChannelService,
    WhatsAppWebhookSignatureService,
    WhatsAppInboundBridgeService,
    WhatsAppWebhookService,
  ],
  exports: [
    WhatsAppRepository,
    MetaCloudApiService,
    WhatsAppChannelService,
    WhatsAppInboundBridgeService,
  ],
})
export class WhatsAppModule {}
