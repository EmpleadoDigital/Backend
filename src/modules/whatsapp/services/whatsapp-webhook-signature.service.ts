import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppConfigService } from '../../../core/config/app-config.service.js';

@Injectable()
export class WhatsAppWebhookSignatureService {
  constructor(private readonly appConfig: AppConfigService) {}

  verifySignature(rawBody: Buffer | undefined, signatureHeader?: string): void {
    const appSecret = this.appConfig.metaAppSecret;
    if (!appSecret) {
      throw new ServiceUnavailableException(
        'META_APP_SECRET no configurado para verificar webhooks de WhatsApp',
      );
    }

    if (!rawBody || rawBody.length === 0) {
      throw new UnauthorizedException(
        'Cuerpo sin procesar (rawBody) ausente para verificar firma HMAC',
      );
    }

    if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
      throw new UnauthorizedException(
        'Header X-Hub-Signature-256 ausente o con formato invalido',
      );
    }

    const providedHex = signatureHeader.slice('sha256='.length).trim();
    const expectedHex = createHmac('sha256', appSecret)
      .update(rawBody)
      .digest('hex');

    const providedBuf = Buffer.from(providedHex, 'utf8');
    const expectedBuf = Buffer.from(expectedHex, 'utf8');

    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new UnauthorizedException('Firma HMAC X-Hub-Signature-256 invalida');
    }
  }
}
