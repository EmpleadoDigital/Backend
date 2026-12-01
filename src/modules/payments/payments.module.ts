import { Module } from '@nestjs/common';
import { WhatsAppModule } from '../whatsapp/whatsapp.module.js';
import { PayPalWebhookController } from './controllers/paypal-webhook.controller.js';
import { PaymentsController } from './controllers/payments.controller.js';
import { PublicPaymentsController } from './controllers/public-payments.controller.js';
import { PaymentsRepository } from './repositories/payments.repository.js';
import { PayPalSandboxService } from './services/paypal-sandbox.service.js';
import { PaymentsService } from './services/payments.service.js';

@Module({
  imports: [WhatsAppModule],
  controllers: [
    PaymentsController,
    PublicPaymentsController,
    PayPalWebhookController,
  ],
  providers: [PaymentsRepository, PayPalSandboxService, PaymentsService],
  exports: [PaymentsRepository, PayPalSandboxService, PaymentsService],
})
export class PaymentsModule {}
