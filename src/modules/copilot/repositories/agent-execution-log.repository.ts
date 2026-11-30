import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import type { CopilotToolCallRecord } from '../types/copilot.types.js';

@Injectable()
export class AgentExecutionLogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async recordExecution(params: {
    tenantId: string;
    planId?: string;
    model: string;
    toolsCalled: CopilotToolCallRecord[];
    inputTokens: number;
    outputTokens: number;
    executionResult: Record<string, unknown> | null;
    incrementQuota: boolean;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const log = await tx.agentExecutionLog.create({
        data: {
          tenantId: params.tenantId,
          planId: params.planId ?? null,
          model: params.model,
          toolsCalledJson: params.toolsCalled as unknown as Prisma.InputJsonValue,
          inputTokens: params.inputTokens,
          outputTokens: params.outputTokens,
          executionResultJson:
            (params.executionResult as unknown as Prisma.InputJsonValue) ??
            Prisma.JsonNull,
        },
      });

      if (params.incrementQuota) {
        await tx.subscription.updateMany({
          where: { tenantId: params.tenantId },
          data: {
            aiRequestsUsed: { increment: 1 },
          },
        });
      }

      return log;
    });
  }

  async linkLogToPlan(logId: string, planId: string): Promise<void> {
    await this.prisma.agentExecutionLog.update({
      where: { id: logId },
      data: { planId },
    });
  }
}
