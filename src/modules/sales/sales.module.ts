import { Module } from '@nestjs/common';
import { DiscountRulesModule } from '../discount-rules/discount-rules.module.js';
import { SalesController } from './controllers/sales.controller.js';
import { SalesRepository } from './repositories/sales.repository.js';
import { SalesService } from './services/sales.service.js';

@Module({
  imports: [DiscountRulesModule],
  controllers: [SalesController],
  providers: [SalesRepository, SalesService],
  exports: [SalesRepository, SalesService],
})
export class SalesModule {}
