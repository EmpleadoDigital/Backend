import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../core/decorators/public.decorator.js';
import { CapturePayPalOrderDto } from '../dto/payments.dto.js';
import { PaymentsService } from '../services/payments.service.js';

@ApiTags('Payments Public')
@Public()
@Controller('payments')
export class PublicPaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('paypal/config')
  @ApiOperation({
    summary:
      'Configuracion publica de PayPal Sandbox (Client ID y modo) para el SDK de tarjeta en frontend',
  })
  getPayPalClientConfig() {
    return this.paymentsService.getPayPalClientConfig();
  }

  @Get('public/:paymentId')
  @ApiOperation({
    summary:
      'Resumen publico y seguro de un cobro para la pagina de checkout /pay/:paymentId',
  })
  getPublicSummary(@Param('paymentId') paymentId: string) {
    return this.paymentsService.getPublicPaymentSummary(paymentId);
  }

  @Post('paypal/capture')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Captura una orden aprobada en PayPal Sandbox y marca cita/cobro como PAID',
  })
  capturePayPalOrder(@Body() dto: CapturePayPalOrderDto) {
    return this.paymentsService.capturePayPalOrder(dto.paypalOrderId);
  }
}
