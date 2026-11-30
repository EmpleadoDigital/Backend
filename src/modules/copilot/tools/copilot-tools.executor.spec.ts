import { describe, expect, it, vi } from 'vitest';
import { CopilotToolsExecutor } from './copilot-tools.executor.js';

describe('CopilotToolsExecutor', () => {
  const createMocks = () => {
    const prisma = {
      appointment: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      discountRule: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'rule-1',
            name: 'Promo Martes',
            code: 'MARTES15',
            type: 'PERCENTAGE',
            value: 15,
            applicableScope: 'SERVICES',
            startsAt: new Date('2026-01-01T00:00:00Z'),
            endsAt: new Date('2026-12-31T23:59:59Z'),
          },
        ]),
      },
      customer: { findMany: vi.fn().mockResolvedValue([]) },
      service: { findFirst: vi.fn().mockResolvedValue(null) },
      tenant: { findUnique: vi.fn().mockResolvedValue(null) },
    };

    const slotService = { findFreeSlots: vi.fn() };
    const plansService = {
      getTenantUsage: vi.fn().mockResolvedValue({
        plan: { code: 'BASIC', name: 'Basico' },
        features: { payment_reminders: false },
      }),
    };

    const executor = new CopilotToolsExecutor(
      prisma as never,
      slotService as never,
      plansService as never,
    );

    return { executor, prisma, plansService };
  };

  it('siempre inyecta el tenantId de sesion aunque el modelo envie otro tenantId', async () => {
    const { executor, prisma } = createMocks();

    await executor.execute('tenant-auth-123', 'getAppointmentsByDate', {
      date: '2026-12-01',
      tenantId: 'tenant-ajeno-999',
    });

    expect(prisma.appointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-auth-123',
        }),
      }),
    );
  });

  it('restringe getPendingPayments cuando el tenant esta en Plan BASIC', async () => {
    const { executor } = createMocks();

    const result = (await executor.execute(
      'tenant-basic',
      'getPendingPayments',
      {},
    )) as { restrictedByPlan: boolean; requiredPlan: string };

    expect(result.restrictedByPlan).toBe(true);
    expect(result.requiredPlan).toBe('PRO');
  });

  it('retorna unicamente reglas de descuento vigentes del tenant autenticado', async () => {
    const { executor, prisma } = createMocks();

    const rules = (await executor.execute(
      'tenant-1',
      'getActiveDiscountRules',
      {},
    )) as Array<{ id: string; discountValue: number }>;

    expect(prisma.discountRule.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          isActive: true,
        }),
      }),
    );
    expect(rules).toHaveLength(1);
    expect(rules[0].discountValue).toBe(15);
  });
});
