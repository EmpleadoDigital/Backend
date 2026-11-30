import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import { PlansService } from '../../plans/services/plans.service.js';
import type { CopilotChatDto } from '../dto/copilot.dto.js';
import { AgentExecutionLogRepository } from '../repositories/agent-execution-log.repository.js';
import {
  CopilotRepository,
  type SessionMessageEntry,
} from '../repositories/copilot.repository.js';
import { COPILOT_TOOL_DECLARATIONS } from '../tools/copilot-tools.declarations.js';
import { CopilotToolsExecutor } from '../tools/copilot-tools.executor.js';
import type {
  CopilotBlockedAction,
  CopilotConfirmationItem,
  CopilotPaymentItem,
  CopilotPlanPayload,
  CopilotPromotionItem,
} from '../types/copilot.types.js';
import { GeminiAgentService } from './gemini-agent.service.js';

@Injectable()
export class CopilotOrchestratorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plansService: PlansService,
    private readonly geminiAgent: GeminiAgentService,
    private readonly toolsExecutor: CopilotToolsExecutor,
    private readonly copilotRepo: CopilotRepository,
    private readonly executionLogRepo: AgentExecutionLogRepository,
    private readonly realtimeService: RealtimeService,
  ) {}

  async listSessions(tenantId: string, userId: string) {
    return this.copilotRepo.listSessions(tenantId, userId);
  }

  async getSessionDetail(tenantId: string, sessionId: string) {
    const session = await this.copilotRepo.findSessionById(tenantId, sessionId);
    if (!session) {
      throw new NotFoundException('Sesion de Copiloto no encontrada');
    }
    return session;
  }

  async chat(tenantId: string, userId: string, dto: CopilotChatDto) {
    const [tenant, usage, whatsAppChannel] = await Promise.all([
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          name: true,
          businessType: true,
          addressText: true,
          latitude: true,
          longitude: true,
        },
      }),
      this.plansService.getTenantUsage(tenantId),
      this.prisma.whatsAppChannel.findUnique({
        where: { tenantId },
        select: { isActive: true, displayPhone: true },
      }),
    ]);

    if (!tenant) {
      throw new NotFoundException('Negocio no encontrado');
    }

    const existingSession = dto.sessionId
      ? await this.copilotRepo.findSessionById(tenantId, dto.sessionId)
      : null;

    const existingMessages: SessionMessageEntry[] = existingSession
      ? ((existingSession.messagesJson as unknown as SessionMessageEntry[]) ?? [])
      : [];

    const activeSession =
      existingSession ??
      (await this.copilotRepo.createSession({
        tenantId,
        userId,
        title: dto.prompt.trim().slice(0, 60),
        messages: [],
      }));

    const todayIso = new Date().toISOString().slice(0, 10);
    const systemInstruction = [
      'Eres el Copiloto IA de Empleado Digital para negocios locales en Mexico.',
      `Negocio: "${tenant.name}" (giro: ${tenant.businessType}).`,
      `Fecha actual UTC: ${todayIso}.`,
      `Plan activo: ${usage.plan.code} (${usage.plan.name}).`,
      `Canal WhatsApp activo: ${whatsAppChannel?.isActive ? 'SI' : 'NO'}.`,
      'SIEMPRE consulta las herramientas disponibles antes de proponer citas, adeudos, descuentos o clientes. NUNCA inventes clientes, montos, citas ni descuentos.',
      'Responde UNICAMENTE en JSON valido con la estructura exacta:',
      '{ "summary": string, "confirmations": [{ "appointmentId": string, "customerId": string, "customerName": string, "customerPhone": string, "serviceName": string, "startAt": string, "messageText": string, "includeLocationPin": boolean, "selected": true }], "payments": [{ "appointmentId": string, "customerId": string, "customerName": string, "customerPhone": string, "amount": number, "currency": "MXN", "messageText": string, "includePaypalLink": boolean, "selected": true }], "promotions": [{ "title": string, "targetSegment": "ALL"|"FREQUENT"|"INACTIVE_30D"|"VIP", "discountRuleId": string|null, "slotStart": string|null, "slotEnd": string|null, "messageTemplate": string, "recipients": [{ "customerId": string, "customerName": string, "customerPhone": string, "selected": true }], "selected": true }] }',
      'Si una herramienta indica restrictedByPlan=true (Plan BASIC), deja payments o promotions vacios segun corresponda y explica brevemente en summary.',
    ].join('\n');

    const agentResult = await this.geminiAgent.runWithTools({
      tenantId,
      systemInstruction,
      userPrompt: dto.prompt,
      toolDeclarations: COPILOT_TOOL_DECLARATIONS,
      executeTool: (name, args) =>
        this.toolsExecutor.execute(tenantId, name, args),
      responseMimeType: 'application/json',
      incrementQuota: true,
    });

    const normalizedPlan = this.normalizePlanPayload(
      agentResult.parsedJson,
      agentResult.text,
      usage.features,
    );

    const actionPlan = await this.copilotRepo.createActionPlan({
      tenantId,
      sessionId: activeSession.id,
      promptText: dto.prompt,
      planPayload: normalizedPlan as unknown as Record<string, unknown>,
    });

    await this.executionLogRepo.linkLogToPlan(agentResult.logId, actionPlan.id);

    const nowIso = new Date().toISOString();
    const updatedMessages: SessionMessageEntry[] = [
      ...existingMessages,
      {
        id: randomUUID(),
        role: 'user',
        content: dto.prompt,
        createdAt: nowIso,
      },
      {
        id: randomUUID(),
        role: 'assistant',
        content: normalizedPlan.summary,
        planId: actionPlan.id,
        createdAt: nowIso,
      },
    ];

    await this.copilotRepo.updateSessionMessages(
      activeSession.id,
      updatedMessages,
    );

    this.realtimeService.emitToTenant(
      tenantId,
      REALTIME_EVENTS.COPILOT_PLAN_READY,
      {
        sessionId: activeSession.id,
        planId: actionPlan.id,
        status: actionPlan.status,
        summary: normalizedPlan.summary,
      },
    );

    return {
      sessionId: activeSession.id,
      plan: actionPlan,
      payload: normalizedPlan,
      toolsCalled: agentResult.toolsCalled,
      usage: {
        model: agentResult.model,
        inputTokens: agentResult.inputTokens,
        outputTokens: agentResult.outputTokens,
      },
    };
  }

  private normalizePlanPayload(
    parsed: Record<string, unknown> | null,
    rawText: string,
    features: Record<string, boolean>,
  ): CopilotPlanPayload {
    const blockedByPlan: CopilotBlockedAction[] = [];

    const rawConfirmations = Array.isArray(parsed?.confirmations)
      ? (parsed.confirmations as CopilotConfirmationItem[])
      : [];
    let rawPayments = Array.isArray(parsed?.payments)
      ? (parsed.payments as CopilotPaymentItem[])
      : [];
    let rawPromotions = Array.isArray(parsed?.promotions)
      ? (parsed.promotions as CopilotPromotionItem[])
      : [];

    if (!features.payment_reminders && rawPayments.length > 0) {
      blockedByPlan.push({
        block: 'payments',
        reason:
          'Los recordatorios de cobro con PayPal Sandbox requieren Plan Pro.',
        requiredPlan: 'PRO',
      });
      rawPayments = [];
    }

    if (!features.promotions_campaign && rawPromotions.length > 0) {
      blockedByPlan.push({
        block: 'promotions',
        reason: 'Las campanas masivas de promociones requieren Plan Pro.',
        requiredPlan: 'PRO',
      });
      rawPromotions = [];
    }

    const summary =
      typeof parsed?.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : rawText.trim() || 'Borrador de plan de accion listo para tu aprobacion.';

    return {
      summary,
      confirmations: rawConfirmations.map((c) => ({
        ...c,
        includeLocationPin: Boolean(c.includeLocationPin ?? true),
        selected: c.selected ?? true,
      })),
      payments: rawPayments.map((p) => ({
        ...p,
        currency: p.currency || 'MXN',
        includePaypalLink: Boolean(p.includePaypalLink ?? true),
        selected: p.selected ?? true,
      })),
      promotions: rawPromotions.map((pr) => ({
        ...pr,
        selected: pr.selected ?? true,
        recipients: Array.isArray(pr.recipients)
          ? pr.recipients.map((r) => ({ ...r, selected: r.selected ?? true }))
          : [],
      })),
      blockedByPlan,
    };
  }
}
