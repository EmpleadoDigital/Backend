import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  type RawBodyRequest,
  Req,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../../../core/decorators/public.decorator.js';
import type { MetaWebhookPayload } from '../entities/whatsapp.types.js';
import { WhatsAppWebhookService } from '../services/whatsapp-webhook.service.js';

@ApiTags('WhatsApp Webhook')
@Controller('webhooks/whatsapp')
export class WhatsAppWebhookController {
  constructor(
    private readonly whatsappWebhookService: WhatsAppWebhookService,
  ) {}

  @Public()
  @Get()
  @Header('Content-Type', 'text/plain')
  @ApiOperation({
    summary: 'Handshake de verificacion para Webhook de Meta WhatsApp Cloud API',
  })
  @ApiOkResponse({ description: 'Retorna hub.challenge en texto plano' })
  verifyHandshake(
    @Query('hub.mode') mode?: string,
    @Query('hub.verify_token') verifyToken?: string,
    @Query('hub.challenge') challenge?: string,
  ): string {
    return this.whatsappWebhookService.verifyHandshake(
      mode,
      verifyToken,
      challenge,
    );
  }

  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Recibe eventos Meta WhatsApp verificando firma X-Hub-Signature-256 sobre rawBody',
  })
  receiveWebhook(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-hub-signature-256') signatureHeader: string | undefined,
    @Body() payload: MetaWebhookPayload,
  ): { received: true } {
    return this.whatsappWebhookService.receiveWebhook(
      request.rawBody,
      signatureHeader,
      payload,
    );
  }
}
