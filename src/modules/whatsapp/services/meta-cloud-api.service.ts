import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  MessageDeliveryStatus,
  MessageDirection,
  MessageType,
} from '@prisma/client';
import { AppConfigService } from '../../../core/config/app-config.service.js';
import { EncryptionService } from '../../../core/security/encryption.service.js';
import { normalizePhoneE164 } from '../../customers/utils/phone-e164.util.js';
import { PlansService } from '../../plans/services/plans.service.js';
import type { PlanFeatureKey } from '../../plans/types/plan-features.type.js';
import type {
  SendInteractiveMessageDto,
  SendLocationMessageDto,
  SendMessageResultDto,
  SendTemplateMessageDto,
  SendTextMessageDto,
} from '../dto/whatsapp.dto.js';
import type {
  MetaGraphErrorPayload,
  MetaPhoneMetadata,
  MetaSendApiResponse,
  SyncedWhatsAppTemplate,
} from '../entities/whatsapp.types.js';
import { WhatsAppRepository } from '../repositories/whatsapp.repository.js';

const GRAPH_REQUEST_TIMEOUT_MS = 15_000;
const WINDOW_24H_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class MetaCloudApiService {
  private readonly logger = new Logger(MetaCloudApiService.name);

  constructor(
    private readonly repository: WhatsAppRepository,
    private readonly encryptionService: EncryptionService,
    private readonly plansService: PlansService,
    private readonly appConfig: AppConfigService,
  ) {}

  async sendTemplate(
    tenantId: string,
    dto: SendTemplateMessageDto,
    options?: { requiredFeature?: PlanFeatureKey },
  ): Promise<SendMessageResultDto> {
    const languageCode = dto.languageCode?.trim() || 'es_MX';
    const components =
      dto.bodyParameters && dto.bodyParameters.length > 0
        ? [
            {
              type: 'body',
              parameters: dto.bodyParameters.map((text) => ({
                type: 'text',
                text,
              })),
            },
          ]
        : undefined;

    return this.dispatchOutboundMessage({
      tenantId,
      rawPhone: dto.to,
      messageType: MessageType.TEMPLATE,
      bodySummary: `[template:${dto.templateName}] ${dto.bodyParameters?.join(' | ') ?? ''}`.trim(),
      requiredFeature: options?.requiredFeature,
      enforce24hWindow: false,
      buildPayload: (recipientDigits) => ({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'template',
        template: {
          name: dto.templateName.trim(),
          language: { code: languageCode },
          ...(components ? { components } : {}),
        },
      }),
    });
  }

  async sendInteractiveButtons(
    tenantId: string,
    dto: SendInteractiveMessageDto,
    options?: { requiredFeature?: PlanFeatureKey; enforce24hWindow?: boolean },
  ): Promise<SendMessageResultDto> {
    return this.dispatchOutboundMessage({
      tenantId,
      rawPhone: dto.to,
      messageType: MessageType.INTERACTIVE,
      bodySummary: dto.bodyText.trim(),
      requiredFeature: options?.requiredFeature,
      enforce24hWindow: options?.enforce24hWindow ?? false,
      buildPayload: (recipientDigits) => ({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: dto.bodyText.trim() },
          ...(dto.footerText?.trim()
            ? { footer: { text: dto.footerText.trim() } }
            : {}),
          action: {
            buttons: dto.buttons.map((button) => ({
              type: 'reply',
              reply: {
                id: button.id.trim(),
                title: button.title.trim(),
              },
            })),
          },
        },
      }),
    });
  }

  async sendText(
    tenantId: string,
    dto: SendTextMessageDto,
    options?: { requiredFeature?: PlanFeatureKey; enforce24hWindow?: boolean },
  ): Promise<SendMessageResultDto> {
    return this.dispatchOutboundMessage({
      tenantId,
      rawPhone: dto.to,
      messageType: MessageType.TEXT,
      bodySummary: dto.text.trim(),
      requiredFeature: options?.requiredFeature,
      enforce24hWindow: options?.enforce24hWindow ?? true,
      buildPayload: (recipientDigits) => ({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'text',
        text: {
          preview_url: false,
          body: dto.text.trim(),
        },
      }),
    });
  }

  async sendLocation(
    tenantId: string,
    dto: SendLocationMessageDto,
    options?: { requiredFeature?: PlanFeatureKey },
  ): Promise<SendMessageResultDto> {
    return this.dispatchOutboundMessage({
      tenantId,
      rawPhone: dto.to,
      messageType: MessageType.LOCATION,
      bodySummary: `[location] ${dto.name.trim()} (${dto.latitude}, ${dto.longitude})`,
      requiredFeature: options?.requiredFeature,
      enforce24hWindow: false,
      buildPayload: (recipientDigits) => ({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'location',
        location: {
          latitude: dto.latitude,
          longitude: dto.longitude,
          name: dto.name.trim(),
          ...(dto.address?.trim() ? { address: dto.address.trim() } : {}),
        },
      }),
    });
  }

  async verifyPhoneNumberCredentials(
    phoneNumberId: string,
    accessToken: string,
  ): Promise<MetaPhoneMetadata> {
    const url = `${this.getGraphBaseUrl()}/${encodeURIComponent(phoneNumberId)}?fields=id,display_phone_number,verified_name,quality_rating`;
    const response = await this.performGraphRequest<{
      id?: string;
      display_phone_number?: string;
      verified_name?: string;
      quality_rating?: string;
    }>(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    return {
      id: response.id ?? phoneNumberId,
      displayPhoneNumber: response.display_phone_number ?? '',
      verifiedName: response.verified_name ?? null,
      qualityRating: response.quality_rating ?? null,
    };
  }

  async fetchMessageTemplates(
    wabaId: string,
    accessToken: string,
  ): Promise<SyncedWhatsAppTemplate[]> {
    const url = `${this.getGraphBaseUrl()}/${encodeURIComponent(wabaId)}/message_templates?fields=id,name,language,category,status&limit=100`;
    const response = await this.performGraphRequest<{
      data?: Array<{
        id?: string;
        name?: string;
        language?: string;
        category?: string;
        status?: string;
      }>;
    }>(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    return (response.data ?? [])
      .filter((t) => Boolean(t.name))
      .map((t) => ({
        id: t.id ?? t.name!,
        name: t.name!,
        language: t.language ?? 'es_MX',
        category: t.category ?? 'UTILITY',
        status: t.status ?? 'PENDING',
      }));
  }

  private async dispatchOutboundMessage(params: {
    tenantId: string;
    rawPhone: string;
    messageType: MessageType;
    bodySummary: string;
    requiredFeature?: PlanFeatureKey;
    enforce24hWindow: boolean;
    buildPayload: (recipientDigits: string) => Record<string, unknown>;
  }): Promise<SendMessageResultDto> {
    await this.plansService.validateFeature(
      params.tenantId,
      'whatsapp_automation',
    );
    if (
      params.requiredFeature &&
      params.requiredFeature !== 'whatsapp_automation'
    ) {
      await this.plansService.validateFeature(
        params.tenantId,
        params.requiredFeature,
      );
    }

    const channel = await this.repository.findActiveChannelByTenant(
      params.tenantId,
    );
    if (!channel) {
      throw new NotFoundException(
        'Canal de WhatsApp Business no configurado o inactivo para este negocio',
      );
    }

    const recipientE164 = normalizePhoneE164(params.rawPhone);
    const recipientDigits = recipientE164.slice(1);
    const customer = await this.repository.findOrCreateCustomerByPhone(
      params.tenantId,
      recipientE164,
    );
    const conversation = await this.repository.findOrCreateConversation(
      params.tenantId,
      customer.id,
    );

    if (params.enforce24hWindow) {
      const lastInbound = conversation.lastInboundAt;
      if (
        !lastInbound ||
        Date.now() - lastInbound.getTime() > WINDOW_24H_MS
      ) {
        throw new BadRequestException(
          'La ventana de atencion de 24 horas esta cerrada; utiliza una plantilla aprobada',
        );
      }
    }

    const accessToken = this.encryptionService.decrypt(
      channel.encryptedAccessToken,
    );
    const url = `${this.getGraphBaseUrl()}/${encodeURIComponent(channel.phoneNumberId)}/messages`;
    const payload = params.buildPayload(recipientDigits);

    try {
      const graphResponse = await this.performGraphRequest<MetaSendApiResponse>(
        url,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );

      const metaMessageId = graphResponse.messages?.[0]?.id ?? null;
      const log = await this.repository.createMessageLog({
        tenantId: params.tenantId,
        conversationId: conversation.id,
        direction: MessageDirection.OUTBOUND,
        messageType: params.messageType,
        body: params.bodySummary,
        metaMessageId,
        deliveryStatus: MessageDeliveryStatus.SENT,
      });

      await this.repository.touchConversationOutbound(
        params.tenantId,
        conversation.id,
        new Date(),
      );

      return {
        messageLogId: log.id,
        conversationId: conversation.id,
        metaMessageId,
        messageType: params.messageType,
        deliveryStatus: log.deliveryStatus,
        recipientE164,
      };
    } catch (error: unknown) {
      await this.repository.createMessageLog({
        tenantId: params.tenantId,
        conversationId: conversation.id,
        direction: MessageDirection.OUTBOUND,
        messageType: params.messageType,
        body: params.bodySummary,
        metaMessageId: null,
        deliveryStatus: MessageDeliveryStatus.FAILED,
      });
      throw error;
    }
  }

  private async performGraphRequest<T>(
    url: string,
    init: RequestInit,
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(GRAPH_REQUEST_TIMEOUT_MS),
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Error de red';
      this.logger.error(`Error conectando con Meta Graph API: ${msg}`);
      throw new BadGatewayException(
        `No se pudo comunicar con Meta Graph API: ${msg}`,
      );
    }

    const rawText = await response.text();
    let parsed: (T & MetaGraphErrorPayload) | null = null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as T & MetaGraphErrorPayload) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      throw this.normalizeGraphApiError(response.status, parsed, rawText);
    }

    return (parsed ?? {}) as T;
  }

  private normalizeGraphApiError(
    status: number,
    payload: MetaGraphErrorPayload | null,
    rawText: string,
  ): HttpException {
    const err = payload?.error;
    const code = err?.code;
    const message = err?.message ?? (rawText || `HTTP ${status}`);

    this.logger.warn(
      `Meta Graph API rechazo la solicitud (HTTP ${status}, code ${code ?? 'N/A'}): ${message}`,
    );

    if (code === 190 || status === 401) {
      return new UnauthorizedException(
        `Token de Meta WhatsApp invalido o expirado (code 190): ${message}`,
      );
    }

    if (code === 131047) {
      return new BadRequestException(
        `Ventana de 24 horas cerrada en WhatsApp (code 131047): ${message}`,
      );
    }

    if (code === 131030 || code === 131026 || code === 100) {
      return new BadRequestException(
        `Parametro o numero de telefono rechazado por Meta (${code}): ${message}`,
      );
    }

    if (code === 130429 || code === 80007 || status === 429) {
      return new HttpException(
        `Limite de tasa de Meta Graph API excedido: ${message}`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return new BadGatewayException(
      `Error en Meta WhatsApp Graph API (${code ?? status}): ${message}`,
    );
  }

  private getGraphBaseUrl(): string {
    const version = this.appConfig.metaApiVersion || 'v21.0';
    return `https://graph.facebook.com/${version}`;
  }
}
