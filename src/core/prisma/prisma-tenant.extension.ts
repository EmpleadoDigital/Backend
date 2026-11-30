import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantContextService } from '../security/tenant-context.service.js';

export const TENANT_MODELS = new Set([
  'Resource',
  'Service',
  'Customer',
  'Appointment',
  'GoogleCalendarConnection',
  'Product',
  'Sale',
  'DiscountRule',
  'PromotionCampaign',
  'PaymentRecord',
  'WhatsAppChannel',
  'Conversation',
  'MessageLog',
  'CopilotSession',
  'CopilotActionPlan',
  'AgentExecutionLog',
]);

export function isTenantModel(modelName?: string): boolean {
  if (!modelName) {
    return false;
  }
  const normalized = modelName.charAt(0).toUpperCase() + modelName.slice(1);
  return TENANT_MODELS.has(normalized) || TENANT_MODELS.has(modelName);
}

export function applyTenantIsolationToArgs(
  operation: string,
  args: any = {},
  tenantId: string,
): any {
  const safeArgs = args ? { ...args } : {};

  // 1. Where filters
  const filterOps = [
    'findFirst',
    'findFirstOrThrow',
    'findMany',
    'findUnique',
    'findUniqueOrThrow',
    'count',
    'aggregate',
    'groupBy',
    'update',
    'updateMany',
    'delete',
    'deleteMany',
  ];

  if (filterOps.includes(operation)) {
    if (safeArgs.where?.tenantId && safeArgs.where.tenantId !== tenantId) {
      throw new ForbiddenException(
        `Aislamiento multi-tenant: intento de acceso no autorizado al tenant ${safeArgs.where.tenantId} desde el contexto ${tenantId}`,
      );
    }
    safeArgs.where = {
      ...safeArgs.where,
      tenantId,
    };
  }

  // 2. Create operations
  if (operation === 'create') {
    safeArgs.data = {
      ...safeArgs.data,
      tenantId,
    };
  }

  if (operation === 'createMany' || operation === 'createManyAndReturn') {
    if (Array.isArray(safeArgs.data)) {
      safeArgs.data = safeArgs.data.map((item: any) => ({
        ...item,
        tenantId,
      }));
    } else if (safeArgs.data) {
      safeArgs.data = {
        ...safeArgs.data,
        tenantId,
      };
    }
  }

  // 3. Upsert
  if (operation === 'upsert') {
    if (safeArgs.where?.tenantId && safeArgs.where.tenantId !== tenantId) {
      throw new ForbiddenException(
        `Aislamiento multi-tenant: intento de acceso no autorizado al tenant ${safeArgs.where.tenantId} desde el contexto ${tenantId}`,
      );
    }
    safeArgs.where = { ...safeArgs.where, tenantId };
    safeArgs.create = { ...safeArgs.create, tenantId };
    safeArgs.update = { ...safeArgs.update, tenantId };
  }

  return safeArgs;
}

const RETRYABLE_READ_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
]);

function isTransientConnectionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const code = (error as { code?: string }).code;
  if (code === 'P1017' || code === 'P1001' || code === 'P2024') {
    return true;
  }
  const message =
    error instanceof Error ? error.message : String((error as { message?: string }).message ?? '');
  return (
    message.includes('Server has closed the connection') ||
    message.includes("Can't reach database server") ||
    message.includes('Timed out fetching a new connection from the connection pool')
  );
}

export function createTenantExtension(tenantContext?: TenantContextService) {
  return Prisma.defineExtension((client) => {
    return client.$extends({
      name: 'tenant-isolation',
      query: {
        $allModels: {
          async $allOperations({ model, operation, args, query }) {
            const tenantId = tenantContext?.getTenantId();
            const finalArgs =
              tenantId && isTenantModel(model)
                ? applyTenantIsolationToArgs(operation, args, tenantId)
                : args;

            if (!RETRYABLE_READ_OPS.has(operation)) {
              return query(finalArgs);
            }

            try {
              return await query(finalArgs);
            } catch (error) {
              if (!isTransientConnectionError(error)) {
                throw error;
              }
              await new Promise((resolve) => setTimeout(resolve, 150));
              return query(finalArgs);
            }
          },
        },
      },
    });
  });
}
