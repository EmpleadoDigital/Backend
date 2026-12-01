import { Module } from '@nestjs/common';
import { DiscountRulesModule } from '../discount-rules/discount-rules.module.js';
import { WhatsAppModule } from '../whatsapp/whatsapp.module.js';
import { PromotionsController } from './controllers/promotions.controller.js';
import { PromotionsRepository } from './repositories/promotions.repository.js';
import { PromotionsService } from './services/promotions.service.js';

@Module({
  imports: [DiscountRulesModule, WhatsAppModule],
  controllers: [PromotionsController],
  providers: [PromotionsRepository, PromotionsService],
  exports: [PromotionsRepository, PromotionsService],
})
export class PromotionsModule {}
