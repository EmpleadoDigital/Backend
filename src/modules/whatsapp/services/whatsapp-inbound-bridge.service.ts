import { Injectable, Logger } from '@nestjs/common';
import type { InboundWhatsAppEvent } from '../entities/whatsapp.types.js';

export type InboundMessageHandler = (
  event: InboundWhatsAppEvent,
) => Promise<void>;

@Injectable()
export class WhatsAppInboundBridgeService {
  private readonly logger = new Logger(WhatsAppInboundBridgeService.name);
  private handler: InboundMessageHandler | null = null;

  registerInboundMessageHandler(handler: InboundMessageHandler): void {
    this.handler = handler;
  }

  async dispatchInboundMessage(event: InboundWhatsAppEvent): Promise<void> {
    if (!this.handler) {
      return;
    }
    try {
      await this.handler(event);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Error desconocido';
      this.logger.warn(
        `Error procesando mensaje entrante en bridge (${event.metaMessageId}): ${msg}`,
      );
    }
  }
}
