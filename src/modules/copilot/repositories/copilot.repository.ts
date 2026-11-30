import { Injectable } from '@nestjs/common';
import { CopilotPlanStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

export interface SessionMessageEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  planId?: string;
  createdAt: string;
}

@Injectable()
export class CopilotRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listSessions(tenantId: string, userId: string) {
    return this.prisma.copilotSession.findMany({
      where: { tenantId, userId },
      orderBy: { updatedAt: 'desc' },
      take: 30,
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { plans: true } },
      },
    });
  }

  async findSessionById(tenantId: string, sessionId: string) {
    return this.prisma.copilotSession.findFirst({
      where: { id: sessionId, tenantId },
      include: {
        plans: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  async createSession(params: {
    tenantId: string;
    userId: string;
    title: string;
    messages: SessionMessageEntry[];
  }) {
    return this.prisma.copilotSession.create({
      data: {
        tenantId: params.tenantId,
        userId: params.userId,
        title: params.title,
        messagesJson: params.messages as unknown as Prisma.InputJsonValue,
      },
    });
  }

  async updateSessionMessages(
    sessionId: string,
    messages: SessionMessageEntry[],
  ) {
    return this.prisma.copilotSession.update({
      where: { id: sessionId },
      data: {
        messagesJson: messages as unknown as Prisma.InputJsonValue,
      },
    });
  }

  async createActionPlan(params: {
    tenantId: string;
    sessionId: string;
    promptText: string;
    planPayload: Record<string, unknown>;
  }) {
    return this.prisma.copilotActionPlan.create({
      data: {
        tenantId: params.tenantId,
        sessionId: params.sessionId,
        promptText: params.promptText,
        status: CopilotPlanStatus.PENDING_APPROVAL,
        planPayloadJson: params.planPayload as unknown as Prisma.InputJsonValue,
      },
    });
  }

  async findActionPlanById(tenantId: string, planId: string) {
    return this.prisma.copilotActionPlan.findFirst({
      where: { id: planId, tenantId },
    });
  }

  async updateActionPlanStatus(params: {
    planId: string;
    status: CopilotPlanStatus;
    approvedById?: string;
    executedAt?: Date;
    planPayload?: Record<string, unknown>;
  }) {
    return this.prisma.copilotActionPlan.update({
      where: { id: params.planId },
      data: {
        status: params.status,
        ...(params.approvedById ? { approvedById: params.approvedById } : {}),
        ...(params.executedAt ? { executedAt: params.executedAt } : {}),
        ...(params.planPayload
          ? {
              planPayloadJson:
                params.planPayload as unknown as Prisma.InputJsonValue,
            }
          : {}),
      },
    });
  }
}
