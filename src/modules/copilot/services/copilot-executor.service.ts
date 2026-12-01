import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AppointmentStatus,
  CampaignSource,
  CampaignStatus,
  CopilotPlanStatus,
  PromotionSegment,
} from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import { PaymentsService } from '../../payments/services/payments.service.js';
import { PlansService } from '../../plans/services/plans.service.js';
import { MetaCloudApiService } from '../../whatsapp/services/meta-cloud-api.service.js';
import type { ExecuteCopilotPlanDto } from '../dto/copilot.dto.js';
import { AgentExecutionLogRepository } from '../repositories/agent-execution-log.repository.js';
import { CopilotRepository } from '../repositories/copilot.repository.js';
import type { CopilotPlanPayload } from '../types/copilot.types.js';

@Injectable()
export class CopilotExecutorService {
  private readonly logger = new Logger(CopilotExecutorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly copilotRepo: CopilotRepository,
    private readonly executionLogRepo: AgentExecutionLogRepository,
    private readonly plansService: PlansService,
    private readonly metaCloudApi: MetaCloudApiService,
    private readonly realtimeService: RealtimeService,
    @Optional() private readonly paymentsService?: PaymentsService,
  ) {}

  async executePlan(
    tenantId: string,
    userId: string,
    planId: string,
    dto: ExecuteCopilotPlanDto,
  ) {
    const plan = await this.copilotRepo.findActionPlanById(tenantId, planId);
    if (!plan) {
      throw new NotFoundException('Plan de accion no encontrado');
    }

    if (
      plan.status === CopilotPlanStatus.EXECUTED ||
      plan.status === CopilotPlanStatus.PARTIALLY_APPROVED
    ) {
      throw new ConflictException('Este plan de accion ya fue ejecutado');
    }

    if (plan.status === CopilotPlanStatus.REJECTED) {
      throw new ConflictException('Este plan de accion ya fue rechazado');
    }

    const usage = await this.plansService.getTenantUsage(tenantId);
    const payload = plan.planPayloadJson as unknown as CopilotPlanPayload;
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        name: true,
        address: true,
        lat: true,
        lng: true,
      },
    });

    const confirmationSelections = new Map(
      (dto.confirmations ?? []).map((c) => [c.appointmentId, c]),
    );
    const paymentSelections = new Map(
      (dto.payments ?? []).map((p) => [
        p.appointmentId ?? p.customerId,
        p,
      ]),
    );

    let confirmationsSent = 0;
    let confirmationsFailed = 0;
    let paymentsSent = 0;
    let paymentsFailed = 0;
    let promotionsSent = 0;
    let totalSelected = 0;
    let totalAvailable = 0;

    // 1. Confirmaciones de citas
    const confirmations = payload.confirmations ?? [];
    totalAvailable += confirmations.length;
    for (const item of confirmations) {
      const override = confirmationSelections.get(item.appointmentId);
      const isSelected = override ? override.selected : item.selected;
      if (!isSelected) continue;
      totalSelected++;

      const textToSend = override?.messageText?.trim() || item.messageText;
      const includePin =
        override?.includeLocationPin ?? item.includeLocationPin;

      try {
        await this.metaCloudApi.sendInteractiveButtons(
          tenantId,
          {
            to: item.customerPhone,
            bodyText: textToSend,
            footerText: tenant?.name,
            buttons: [
              { id: 'CONFIRMAR', title: 'Confirmar' },
              { id: 'REPROGRAMAR', title: 'Reprogramar' },
              { id: 'CANCELAR', title: 'Cancelar' },
            ],
          },
          { enforce24hWindow: false },
        );

        if (
          includePin &&
          tenant?.lat !== null &&
          tenant?.lat !== undefined &&
          tenant?.lng !== null &&
          tenant?.lng !== undefined
        ) {
          await this.metaCloudApi.sendLocation(tenantId, {
            to: item.customerPhone,
            latitude: Number(tenant.lat),
            longitude: Number(tenant.lng),
            name: tenant.name,
            address: tenant.address ?? undefined,
          });
        }

        await this.prisma.appointment.updateMany({
          where: { id: item.appointmentId, tenantId },
          data: { status: AppointmentStatus.CONFIRMATION_SENT },
        });
        confirmationsSent++;
      } catch (error: unknown) {
        confirmationsFailed++;
        const msg =
          error instanceof Error ? error.message : 'Error enviando confirmacion';
        this.logger.warn(`Fallo confirmacion ${item.appointmentId}: ${msg}`);
      }

      this.realtimeService.emitToTenant(
        tenantId,
        REALTIME_EVENTS.COPILOT_EXECUTION_PROGRESS,
        {
          planId,
          block: 'confirmations',
          processed: confirmationsSent + confirmationsFailed,
          total: confirmations.length,
        },
      );
    }

    // 2. Recordatorios de cobro (Pro)
    const payments = payload.payments ?? [];
    if (payments.length > 0 && usage.features.payment_reminders) {
      totalAvailable += payments.length;
      for (const item of payments) {
        const key = item.appointmentId ?? item.customerId;
        const override = paymentSelections.get(key);
        const isSelected = override ? override.selected : item.selected;
        if (!isSelected) continue;
        totalSelected++;

        const textToSend = override?.messageText?.trim() || item.messageText;
        try {
          if (item.appointmentId && this.paymentsService) {
            await this.paymentsService.sendPaymentReminder(
              tenantId,
              item.appointmentId,
              {
                includePayPalLink: true,
                customMessage: textToSend,
              },
            );
          } else {
            await this.metaCloudApi.sendText(
              tenantId,
              { to: item.customerPhone, text: textToSend },
              { enforce24hWindow: false },
            );
          }
          paymentsSent++;
        } catch (error: unknown) {
          paymentsFailed++;
          const msg =
            error instanceof Error ? error.message : 'Error enviando cobro';
          this.logger.warn(`Fallo cobro ${key}: ${msg}`);
        }

        this.realtimeService.emitToTenant(
          tenantId,
          REALTIME_EVENTS.COPILOT_EXECUTION_PROGRESS,
          {
            planId,
            block: 'payments',
            processed: paymentsSent + paymentsFailed,
            total: payments.length,
          },
        );
      }
    }

    // 3. Promociones dirigidas (Pro)
    const promotions = payload.promotions ?? [];
    if (promotions.length > 0 && usage.features.promotions_campaign) {
      totalAvailable += promotions.length;
      for (let idx = 0; idx < promotions.length; idx++) {
        const promo = promotions[idx];
        const override = dto.promotions?.[idx];
        const isSelected = override ? override.selected : promo.selected;
        if (!isSelected) continue;
        totalSelected++;

        const template =
          override?.messageTemplate?.trim() || promo.messageTemplate;
        const overrideRecipients = new Map(
          (override?.recipients ?? []).map((r) => [r.customerId, r.selected]),
        );

        const activeRecipients = (promo.recipients ?? []).filter((r) =>
          overrideRecipients.has(r.customerId)
            ? overrideRecipients.get(r.customerId)
            : r.selected,
        );

        let sentInCampaign = 0;
        for (const rec of activeRecipients) {
          try {
            await this.metaCloudApi.sendText(
              tenantId,
              { to: rec.customerPhone, text: template },
              { enforce24hWindow: false },
            );
            sentInCampaign++;
          } catch (error: unknown) {
            const msg =
              error instanceof Error ? error.message : 'Error enviando promo';
            this.logger.warn(`Fallo promo a ${rec.customerPhone}: ${msg}`);
          }
        }

        await this.prisma.promotionCampaign.create({
          data: {
            tenantId,
            title: override?.title?.trim() || promo.title,
            messageTemplate: template,
            discountRuleId: promo.discountRuleId ?? null,
            targetSegment:
              (promo.targetSegment as PromotionSegment) ??
              PromotionSegment.ALL,
            slotStart: promo.slotStart ? new Date(promo.slotStart) : null,
            slotEnd: promo.slotEnd ? new Date(promo.slotEnd) : null,
            source: CampaignSource.COPILOT,
            status: CampaignStatus.SENT,
            recipientsCount: sentInCampaign,
            sentAt: new Date(),
          },
        });

        promotionsSent += sentInCampaign;
        this.realtimeService.emitToTenant(
          tenantId,
          REALTIME_EVENTS.COPILOT_EXECUTION_PROGRESS,
          {
            planId,
            block: 'promotions',
            processed: idx + 1,
            total: promotions.length,
          },
        );
      }
    }

    const finalStatus =
      totalSelected > 0 && totalSelected === totalAvailable
        ? CopilotPlanStatus.EXECUTED
        : CopilotPlanStatus.PARTIALLY_APPROVED;

    const executionSummary = {
      confirmations: {
        sent: confirmationsSent,
        failed: confirmationsFailed,
        total: confirmations.length,
      },
      payments: {
        sent: paymentsSent,
        failed: paymentsFailed,
        total: payments.length,
      },
      promotions: {
        recipientsSent: promotionsSent,
        campaignsCreated: promotions.length,
      },
      summary: {
        status: finalStatus,
        totalSelected,
        totalAvailable,
        executedAt: new Date().toISOString(),
      },
    };

    const updatedPlan = await this.copilotRepo.updateActionPlanStatus({
      planId,
      status: finalStatus,
      approvedById: userId,
      executedAt: new Date(),
    });

    await this.executionLogRepo.recordExecution({
      tenantId,
      planId,
      model: 'copilot-executor',
      toolsCalled: [],
      inputTokens: 0,
      outputTokens: 0,
      executionResult: executionSummary,
      incrementQuota: false,
    });

    return {
      plan: updatedPlan,
      results: executionSummary,
    };
  }

  async rejectPlan(tenantId: string, userId: string, planId: string) {
    const plan = await this.copilotRepo.findActionPlanById(tenantId, planId);
    if (!plan) {
      throw new NotFoundException('Plan de accion no encontrado');
    }

    if (
      plan.status === CopilotPlanStatus.EXECUTED ||
      plan.status === CopilotPlanStatus.PARTIALLY_APPROVED
    ) {
      throw new ConflictException(
        'No se puede rechazar un plan que ya fue ejecutado',
      );
    }

    return this.copilotRepo.updateActionPlanStatus({
      planId,
      status: CopilotPlanStatus.REJECTED,
      approvedById: userId,
    });
  }
}
