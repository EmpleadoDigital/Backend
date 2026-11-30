import { Module } from '@nestjs/common';
import { WhatsAppChannelController } from './controllers/whatsapp-channel.controller.js';
import { WhatsAppRepository } from './repositories/whatsapp.repository.js';
import { MetaCloudApiService } from './services/meta-cloud-api.service.js';
import { WhatsAppChannelService } from './services/whatsapp-channel.service.js';

@Module({
  controllers: [WhatsAppChannelController],
  providers: [WhatsAppRepository, MetaCloudApiService, WhatsAppChannelService],
  exports: [WhatsAppRepository, MetaCloudApiService, WhatsAppChannelService],
})
export class WhatsAppModule {}
