import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  CampaignSource,
  CampaignStatus,
  DiscountScope,
  PromotionSegment,
} from '@prisma/client';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import { DiscountRulesService } from '../../discount-rules/services/discount-rules.service.js';
import { PlansService } from '../../plans/services/plans.service.js';
import { MetaCloudApiService } from '../../whatsapp/services/meta-cloud-api.service.js';
import type {
  CreatePromotionDto,
  PreviewAudienceQueryDto,
  SendPromotionDto,
} from '../dto/promotions.dto.js';
import { PromotionsRepository } from '../repositories/promotions.repository.js';

@Injectable()
export class PromotionsService {
  private readonly logger = new Logger(PromotionsService.name);

  constructor(
    private readonly repository: PromotionsRepository,
    private readonly discountRulesService: DiscountRulesService,
    private readonly plansService: PlansService,
    private readonly metaCloudApi: MetaCloudApiService,
    private readonly realtimeService: RealtimeService,
  ) {}

  list(tenantId: string) {
    return this.repository.listCampaigns(tenantId);
  }

  async previewAudience(tenantId: string, query: PreviewAudienceQueryDto) {
    const customerIds = query.customerIds
      ? query.customerIds
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean)
      : undefined;

    const recipients = await this.repository.previewAudience(tenantId, {
      segment: query.segment ?? PromotionSegment.ALL,
      tag: query.tag,
      inactiveDays: query.inactiveDays,
      minAppointments: query.minAppointments,
      customerIds,
    });

    return {
      segment: query.segment ?? PromotionSegment.ALL,
      total: recipients.length,
      recipients,
    };
  }

  async create(tenantId: string, dto: CreatePromotionDto) {
    if (dto.discountRuleId) {
      await this.discountRulesService.validateRuleForNow(
        tenantId,
        dto.discountRuleId,
        DiscountScope.ALL,
      );
    }

    const slotStart = dto.slotStart ? new Date(dto.slotStart) : null;
    const slotEnd = dto.slotEnd ? new Date(dto.slotEnd) : null;
    if (slotStart && slotEnd && slotEnd <= slotStart) {
      throw new BadRequestException(
        'slotEnd debe ser posterior a slotStart',
      );
    }

    return this.repository.createCampaign({
      tenantId,
      title: dto.title.trim(),
      messageTemplate: dto.messageTemplate.trim(),
      discountRuleId: dto.discountRuleId ?? null,
      targetSegment: dto.targetSegment ?? PromotionSegment.ALL,
      slotStart,
      slotEnd,
      source: dto.source ?? CampaignSource.MANUAL,
    });
  }

  async sendCampaign(tenantId: string, id: string, dto: SendPromotionDto = {}) {
    const campaign = await this.repository.findById(tenantId, id);
    if (!campaign) {
      throw new NotFoundException('Campana de promocion no encontrada');
    }

    if (campaign.status === CampaignStatus.SENT) {
      throw new BadRequestException('Esta campana ya fue enviada');
    }

    if (campaign.discountRuleId) {
      await this.discountRulesService.validateRuleForNow(
        tenantId,
        campaign.discountRuleId,
        DiscountScope.ALL,
      );
    }

    const explicitIds = dto.recipientCustomerId
      ? [dto.recipientCustomerId.trim()]
      : dto.customerIds?.map((cid) => cid.trim()).filter(Boolean);

    const isSingleManual =
      Boolean(dto.recipientCustomerId) ||
      (Array.isArray(explicitIds) && explicitIds.length === 1);

    if (isSingleManual) {
      // Plan BASIC (y PRO) permite envio individual manual por WhatsApp
      await this.plansService.validateFeature(tenantId, 'whatsapp_automation');
    } else {
      // Campanas segmentadas o masivas requieren Plan PRO
      await this.plansService.validateFeature(tenantId, 'promotions_campaign');
    }

    const recipients = await this.repository.previewAudience(tenantId, {
      segment: isSingleManual
        ? PromotionSegment.CUSTOM
        : campaign.targetSegment,
      tag: dto.tag,
      inactiveDays: dto.inactiveDays,
      minAppointments: dto.minAppointments,
      customerIds: explicitIds,
    });

    if (recipients.length === 0) {
      throw new BadRequestException(
        'No hay destinatarios que coincidan con el segmento seleccionado',
      );
    }

    let sent = 0;
    let failed = 0;

    for (const recipient of recipients) {
      try {
        await this.metaCloudApi.sendTemplate(tenantId, {
          to: recipient.phone,
          templateName: 'promocion_espacio_libre',
          languageCode: 'es_MX',
          bodyParameters: [
            recipient.fullName,
            campaign.title,
            campaign.messageTemplate,
          ],
        });
        sent++;
      } catch (error: unknown) {
        failed++;
        const msg =
          error instanceof Error ? error.message : 'Error enviando promocion';
        this.logger.warn(
          `Fallo envio de promocion ${campaign.id} a ${recipient.phone}: ${msg}`,
        );
      }
    }

    if (sent === 0 && failed > 0) {
      throw new BadRequestException(
        'Ningun mensaje pudo enviarse por Meta WhatsApp; verifica el canal configurado',
      );
    }

    const bookingsConverted =
      await this.repository.countRecoveredAppointmentsSince(
        tenantId,
        campaign.createdAt,
      );

    const updated = await this.repository.markCampaignSent({
      id: campaign.id,
      recipientsCount: sent,
      bookingsConverted,
    });

    this.realtimeService.emitToTenant(
      tenantId,
      REALTIME_EVENTS.PROMOTION_SENT,
      {
        campaignId: updated.id,
        title: updated.title,
        source: updated.source,
        targetSegment: updated.targetSegment,
        recipientsCount: sent,
        failedCount: failed,
        bookingsConverted,
      },
    );

    return {
      campaign: updated,
      sent,
      failed,
      totalTargeted: recipients.length,
    };
  }
}
