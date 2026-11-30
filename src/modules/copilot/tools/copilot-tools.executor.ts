import { Injectable } from '@nestjs/common';
import { AppointmentPaymentStatus, AppointmentStatus } from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import { AppointmentsSlotService } from '../../appointments/services/appointments-slot.service.js';
import { PlansService } from '../../plans/services/plans.service.js';

@Injectable()
export class CopilotToolsExecutor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly appointmentsSlotService: AppointmentsSlotService,
    private readonly plansService: PlansService,
  ) {}

  async execute(
    tenantId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    switch (toolName) {
      case 'getAppointmentsByDate':
        return this.getAppointmentsByDate(tenantId, args);
      case 'detectFreeSlots':
        return this.detectFreeSlots(tenantId, args);
      case 'getPendingPayments':
        return this.getPendingPayments(tenantId, args);
      case 'getActiveDiscountRules':
        return this.getActiveDiscountRules(tenantId);
      case 'getFrequentCustomers':
        return this.getFrequentCustomers(tenantId, args);
      case 'getBusinessLocation':
        return this.getBusinessLocation(tenantId);
      default:
        return { error: `Herramienta desconocida: ${toolName}` };
    }
  }

  async getAppointmentsByDate(
    tenantId: string,
    args: Record<string, unknown>,
  ) {
    const dateStr =
      typeof args.date === 'string' && args.date.trim()
        ? args.date.trim()
        : new Date().toISOString().slice(0, 10);
    const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
    const dayEnd = new Date(`${dateStr}T23:59:59.999Z`);
    const statusFilter =
      typeof args.status === 'string' &&
      Object.values(AppointmentStatus).includes(args.status as AppointmentStatus)
        ? (args.status as AppointmentStatus)
        : undefined;

    const rows = await this.prisma.appointment.findMany({
      where: {
        tenantId,
        startAt: { gte: dayStart, lte: dayEnd },
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      include: {
        customer: { select: { id: true, fullName: true, phone: true } },
        service: { select: { id: true, name: true, durationMinutes: true } },
        resource: { select: { id: true, name: true } },
      },
      orderBy: { startAt: 'asc' },
      take: 50,
    });

    return rows.map((a) => ({
      appointmentId: a.id,
      status: a.status,
      paymentStatus: a.paymentStatus,
      startAt: a.startAt.toISOString(),
      endAt: a.endAt.toISOString(),
      priceTotal: Number(a.priceTotal),
      amountPaid: Number(a.amountPaid),
      customerId: a.customer.id,
      customerName: a.customer.fullName,
      customerPhone: a.customer.phone,
      serviceName: a.service.name,
      resourceName: a.resource.name,
    }));
  }

  async detectFreeSlots(tenantId: string, args: Record<string, unknown>) {
    const date =
      typeof args.date === 'string' && args.date.trim()
        ? args.date.trim()
        : new Date().toISOString().slice(0, 10);
    const resourceId =
      typeof args.resourceId === 'string' && args.resourceId.trim()
        ? args.resourceId.trim()
        : undefined;

    const firstService = await this.prisma.service.findFirst({
      where: { tenantId, isActive: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, durationMinutes: true },
    });

    if (!firstService) {
      return {
        date,
        slots: [],
        message: 'No hay servicios activos configurados para calcular huecos.',
      };
    }

    const result = await this.appointmentsSlotService.findFreeSlots(tenantId, {
      date,
      serviceId: firstService.id,
      resourceId,
    });

    return {
      date,
      serviceReference: firstService.name,
      slots: result.slots.slice(0, 15),
    };
  }

  async getPendingPayments(tenantId: string, args: Record<string, unknown>) {
    const usage = await this.plansService.getTenantUsage(tenantId);
    if (!usage.features.payment_reminders) {
      return {
        restrictedByPlan: true,
        currentPlan: usage.plan.code,
        requiredPlan: 'PRO',
        message:
          'Los recordatorios de cobro y links PayPal Sandbox requieren Plan Pro.',
        items: [],
      };
    }

    const limit =
      typeof args.limit === 'number' && args.limit > 0
        ? Math.min(args.limit, 50)
        : 20;

    const pendingAppointments = await this.prisma.appointment.findMany({
      where: {
        tenantId,
        status: { not: AppointmentStatus.CANCELLED },
        paymentStatus: {
          in: [
            AppointmentPaymentStatus.UNPAID,
            AppointmentPaymentStatus.PARTIAL,
          ],
        },
      },
      include: {
        customer: { select: { id: true, fullName: true, phone: true } },
        service: { select: { name: true } },
      },
      orderBy: { startAt: 'desc' },
      take: limit,
    });

    return {
      restrictedByPlan: false,
      items: pendingAppointments.map((a) => ({
        appointmentId: a.id,
        customerId: a.customer.id,
        customerName: a.customer.fullName,
        customerPhone: a.customer.phone,
        serviceName: a.service.name,
        priceTotal: Number(a.priceTotal),
        amountPaid: Number(a.amountPaid),
        balanceDue: Math.max(0, Number(a.priceTotal) - Number(a.amountPaid)),
        startAt: a.startAt.toISOString(),
      })),
    };
  }

  async getActiveDiscountRules(tenantId: string) {
    const now = new Date();
    const rules = await this.prisma.discountRule.findMany({
      where: {
        tenantId,
        isActive: true,
        startsAt: { lte: now },
        endsAt: { gte: now },
      },
      orderBy: { createdAt: 'desc' },
    });

    return rules.map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code,
      discountType: r.type,
      discountValue: Number(r.value),
      scope: r.applicableScope,
      startsAt: r.startsAt.toISOString(),
      endsAt: r.endsAt.toISOString(),
    }));
  }

  async getFrequentCustomers(tenantId: string, args: Record<string, unknown>) {
    const limit =
      typeof args.limit === 'number' && args.limit > 0
        ? Math.min(args.limit, 50)
        : 20;
    const segment =
      typeof args.segment === 'string' ? args.segment.toUpperCase() : 'ALL';

    const customers = await this.prisma.customer.findMany({
      where: { tenantId },
      include: {
        _count: { select: { appointments: true, sales: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: limit * 2,
    });

    const enriched = customers.map((c) => ({
      customerId: c.id,
      name: c.fullName,
      phoneE164: c.phone,
      visitsCount: Math.max(c.totalVisits, c._count.appointments + c._count.sales),
      tags: c.tags,
    }));

    const filtered =
      segment === 'FREQUENT'
        ? enriched.filter((c) => c.visitsCount >= 2)
        : enriched;

    return filtered.slice(0, limit);
  }

  async getBusinessLocation(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        name: true,
        addressText: true,
        latitude: true,
        longitude: true,
        clabe: true,
      },
    });

    if (!tenant) {
      return { error: 'Negocio no encontrado' };
    }

    return {
      name: tenant.name,
      addressText: tenant.addressText,
      latitude: tenant.latitude ? Number(tenant.latitude) : null,
      longitude: tenant.longitude ? Number(tenant.longitude) : null,
      hasCoordinates:
        tenant.latitude !== null && tenant.longitude !== null,
    };
  }
}
