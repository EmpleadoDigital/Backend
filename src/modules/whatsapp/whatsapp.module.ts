import { Module } from '@nestjs/common';
import { WhatsAppRepository } from './repositories/whatsapp.repository.js';
import { MetaCloudApiService } from './services/meta-cloud-api.service.js';

@Module({
  providers: [WhatsAppRepository, MetaCloudApiService],
  exports: [WhatsAppRepository, MetaCloudApiService],
})
export class WhatsAppModule {}
