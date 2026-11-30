import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { WhatsAppChannelController } from './controllers/whatsapp-channel.controller.js';
import { WhatsAppWebhookController } from './controllers/whatsapp-webhook.controller.js';
import { WhatsAppRepository } from './repositories/whatsapp.repository.js';
import { MetaCloudApiService } from './services/meta-cloud-api.service.js';
import { WhatsAppChannelService } from './services/whatsapp-channel.service.js';
import { WhatsAppInboundBridgeService } from './services/whatsapp-inbound-bridge.service.js';
import { WhatsAppInboundProcessorService } from './services/whatsapp-inbound-processor.service.js';
import { WhatsAppWebhookSignatureService } from './services/whatsapp-webhook-signature.service.js';
import { WhatsAppWebhookService } from './services/whatsapp-webhook.service.js';

@Module({
  imports: [AppointmentsModule],
  controllers: [WhatsAppChannelController, WhatsAppWebhookController],
  providers: [
    WhatsAppRepository,
    MetaCloudApiService,
    WhatsAppChannelService,
    WhatsAppWebhookSignatureService,
    WhatsAppInboundBridgeService,
    WhatsAppInboundProcessorService,
    WhatsAppWebhookService,
  ],
  exports: [
    WhatsAppRepository,
    MetaCloudApiService,
    WhatsAppChannelService,
    WhatsAppInboundBridgeService,
    WhatsAppInboundProcessorService,
  ],
})
export class WhatsAppModule {}
