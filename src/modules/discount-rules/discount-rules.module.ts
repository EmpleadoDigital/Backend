import { Module } from '@nestjs/common';
import { DiscountRulesController } from './controllers/discount-rules.controller.js';
import { DiscountRulesRepository } from './repositories/discount-rules.repository.js';
import { DiscountRulesService } from './services/discount-rules.service.js';

@Module({
  controllers: [DiscountRulesController],
  providers: [DiscountRulesRepository, DiscountRulesService],
  exports: [DiscountRulesService],
})
export class DiscountRulesModule {}
