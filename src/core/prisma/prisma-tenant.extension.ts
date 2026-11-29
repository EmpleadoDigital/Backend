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

export function createTenantExtension(tenantContext?: TenantContextService) {
  return Prisma.defineExtension((client) => {
    return client.$extends({
      name: 'tenant-isolation',
      query: {
        $allModels: {
          async $allOperations({ model, operation, args, query }) {
            const tenantId = tenantContext?.getTenantId();
            if (!tenantId || !isTenantModel(model)) {
              return query(args);
            }

            const isolatedArgs = applyTenantIsolationToArgs(
              operation,
              args,
              tenantId,
            );
            return query(isolatedArgs);
          },
        },
      },
    });
  });
}
