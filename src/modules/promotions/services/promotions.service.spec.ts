import { ForbiddenException } from '@nestjs/common';
import { CampaignSource, CampaignStatus, PromotionSegment } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeService } from '../../../core/realtime/realtime.service.js';
import type { DiscountRulesService } from '../../discount-rules/services/discount-rules.service.js';
import type { PlansService } from '../../plans/services/plans.service.js';
import type { MetaCloudApiService } from '../../whatsapp/services/meta-cloud-api.service.js';
import type { PromotionsRepository } from '../repositories/promotions.repository.js';
import { PromotionsService } from './promotions.service.js';

describe('PromotionsService (BE-34)', () => {
  let service: PromotionsService;
  let repository: {
    listCampaigns: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    createCampaign: ReturnType<typeof vi.fn>;
    markCampaignSent: ReturnType<typeof vi.fn>;
    countRecoveredAppointmentsSince: ReturnType<typeof vi.fn>;
    previewAudience: ReturnType<typeof vi.fn>;
  };
  let discountRulesService: { validateRuleForNow: ReturnType<typeof vi.fn> };
  let plansService: { validateFeature: ReturnType<typeof vi.fn> };
  let metaCloudApi: { sendTemplate: ReturnType<typeof vi.fn> };
  let realtimeService: { emitToTenant: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    repository = {
      listCampaigns: vi.fn(),
      findById: vi.fn(),
      createCampaign: vi.fn(),
      markCampaignSent: vi.fn(),
      countRecoveredAppointmentsSince: vi.fn(async () => 1),
      previewAudience: vi.fn(),
    };
    discountRulesService = {
      validateRuleForNow: vi.fn(async () => ({ id: 'rule-1' })),
    };
    plansService = {
      validateFeature: vi.fn(async () => undefined),
    };
    metaCloudApi = {
      sendTemplate: vi.fn(async () => ({
        messageLogId: 'm-1',
        metaMessageId: 'wamid.promo',
        deliveryStatus: 'SENT',
      })),
    };
    realtimeService = { emitToTenant: vi.fn() };

    service = new PromotionsService(
      repository as unknown as PromotionsRepository,
      discountRulesService as unknown as DiscountRulesService,
      plansService as unknown as PlansService,
      metaCloudApi as unknown as MetaCloudApiService,
      realtimeService as unknown as RealtimeService,
    );
  });

  it('validates discount rule vigencia via DiscountRulesService when creating campaign', async () => {
    repository.createCampaign.mockImplementation(async (d) => ({
      id: 'camp-1',
      status: CampaignStatus.DRAFT,
      ...d,
    }));

    const res = await service.create('tenant-1', {
      title: 'Viernes 20%',
      messageTemplate: 'Aprovecha 20% hoy',
      discountRuleId: 'rule-1',
      targetSegment: PromotionSegment.FREQUENT,
    });

    expect(discountRulesService.validateRuleForNow).toHaveBeenCalledWith(
      'tenant-1',
      'rule-1',
      'ALL',
    );
    expect(res.title).toBe('Viernes 20%');
  });

  it('enforces promotions_campaign for segmented blast and emits promotion:sent', async () => {
    repository.findById.mockResolvedValue({
      id: 'camp-1',
      tenantId: 'tenant-1',
      title: 'Espacio libre',
      messageTemplate: 'Reserva hoy',
      discountRuleId: null,
      targetSegment: PromotionSegment.INACTIVE,
      source: CampaignSource.MANUAL,
      status: CampaignStatus.DRAFT,
      createdAt: new Date('2026-12-01T18:00:00Z'),
    });
    repository.previewAudience.mockResolvedValue([
      { id: 'c1', fullName: 'Ana', phone: '+525500000001' },
      { id: 'c2', fullName: 'Luis', phone: '+525500000002' },
    ]);
    repository.markCampaignSent.mockResolvedValue({
      id: 'camp-1',
      title: 'Espacio libre',
      source: CampaignSource.MANUAL,
      targetSegment: PromotionSegment.INACTIVE,
      status: CampaignStatus.SENT,
      recipientsCount: 2,
      bookingsConverted: 1,
    });

    const res = await service.sendCampaign('tenant-1', 'camp-1', {});

    expect(plansService.validateFeature).toHaveBeenCalledWith(
      'tenant-1',
      'promotions_campaign',
    );
    expect(metaCloudApi.sendTemplate).toHaveBeenCalledTimes(2);
    expect(res.sent).toBe(2);
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'tenant-1',
      'promotion:sent',
      expect.objectContaining({
        campaignId: 'camp-1',
        recipientsCount: 2,
        bookingsConverted: 1,
      }),
    );
  });

  it('allows single recipient send on BASIC plan via whatsapp_automation and blocks segmented send if PRO missing', async () => {
    repository.findById.mockResolvedValue({
      id: 'camp-2',
      tenantId: 'tenant-basic',
      title: 'Promo 1 a 1',
      messageTemplate: 'Hola',
      discountRuleId: null,
      targetSegment: PromotionSegment.ALL,
      source: CampaignSource.MANUAL,
      status: CampaignStatus.DRAFT,
      createdAt: new Date(),
    });
    repository.previewAudience.mockResolvedValue([
      { id: 'c1', fullName: 'Ana', phone: '+525500000001' },
    ]);
    repository.markCampaignSent.mockResolvedValue({
      id: 'camp-2',
      title: 'Promo 1 a 1',
      source: CampaignSource.MANUAL,
      targetSegment: PromotionSegment.ALL,
      status: CampaignStatus.SENT,
      recipientsCount: 1,
      bookingsConverted: 0,
    });

    await service.sendCampaign('tenant-basic', 'camp-2', {
      recipientCustomerId: 'c1',
    });

    expect(plansService.validateFeature).toHaveBeenCalledWith(
      'tenant-basic',
      'whatsapp_automation',
    );

    plansService.validateFeature.mockRejectedValueOnce(
      new ForbiddenException('Requiere PRO'),
    );

    await expect(
      service.sendCampaign('tenant-basic', 'camp-2', {}),
    ).rejects.toThrow(ForbiddenException);
  });
});
