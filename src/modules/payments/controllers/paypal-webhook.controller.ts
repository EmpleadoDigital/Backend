import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../core/decorators/public.decorator.js';
import { PaymentsService } from '../services/payments.service.js';

@ApiTags('PayPal Webhook')
@Public()
@Controller('webhooks/paypal')
export class PayPalWebhookController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Webhook oficial de PayPal Sandbox con verificacion criptografica /v1/notifications/verify-webhook-signature',
  })
  handleWebhook(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() webhookEvent: Record<string, unknown>,
  ) {
    return this.paymentsService.handlePayPalWebhook(headers, webhookEvent);
  }
}
