import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module.js';
import { SubscriptionsController } from './controllers/subscriptions.controller.js';
import { SubscriptionsRepository } from './repositories/subscriptions.repository.js';
import { SubscriptionsService } from './services/subscriptions.service.js';

@Module({
  imports: [PaymentsModule],
  controllers: [SubscriptionsController],
  providers: [SubscriptionsRepository, SubscriptionsService],
  exports: [SubscriptionsRepository, SubscriptionsService],
})
export class SubscriptionsModule {}
