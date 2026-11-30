import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AppointmentPaymentStatus,
  AppointmentStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';
import type { AppointmentQueryDto } from '../dto/appointments.dto.js';
import { isIntervalWithinWorkingHours } from '../utils/working-hours.util.js';

const APPOINTMENT_INCLUDE = {
  customer: {
    select: { id: true, fullName: true, phone: true },
  },
  resource: {
    select: { id: true, name: true, userId: true },
  },
  service: {
    select: { id: true, name: true },
  },
} satisfies Prisma.AppointmentInclude;

export type AppointmentWithRelations = Prisma.AppointmentGetPayload<{
  include: typeof APPOINTMENT_INCLUDE;
}>;

@Injectable()
export class AppointmentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findMany(
    tenantId: string,
    query: AppointmentQueryDto,
    staffUserId?: string,
  ): Promise<{ items: AppointmentWithRelations[]; total: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;

    const where: Prisma.AppointmentWhereInput = {
      tenantId,
      ...(query.resourceId ? { resourceId: query.resourceId } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(staffUserId ? { resource: { userId: staffUserId } } : {}),
      ...(query.from || query.to
        ? {
            startAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.appointment.findMany({
        where,
        include: APPOINTMENT_INCLUDE,
        orderBy: { startAt: 'asc' },
        skip,
        take: limit,
      }),
      this.prisma.appointment.count({ where }),
    ]);

    return { items, total };
  }

  async findById(
    tenantId: string,
    id: string,
  ): Promise<AppointmentWithRelations | null> {
    return this.prisma.appointment.findFirst({
      where: { id, tenantId },
      include: APPOINTMENT_INCLUDE,
    });
  }

  async findResourceById(
    tenantId: string,
    resourceId: string,
  ): Promise<{
    id: string;
    name: string;
    userId: string | null;
    isActive: boolean;
    workingHoursJson: Prisma.JsonValue;
  } | null> {
    return this.prisma.resource.findFirst({
      where: { id: resourceId, tenantId },
      select: {
        id: true,
        name: true,
        userId: true,
        isActive: true,
        workingHoursJson: true,
      },
    });
  }

  async findActiveResources(
    tenantId: string,
    options?: { resourceId?: string; userId?: string },
  ): Promise<
    Array<{
      id: string;
      name: string;
      userId: string | null;
      workingHoursJson: Prisma.JsonValue;
    }>
  > {
    return this.prisma.resource.findMany({
      where: {
        tenantId,
        isActive: true,
        ...(options?.resourceId ? { id: options.resourceId } : {}),
        ...(options?.userId ? { userId: options.userId } : {}),
      },
      select: {
        id: true,
        name: true,
        userId: true,
        workingHoursJson: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findActiveAppointmentsForResourcesInWindow(
    tenantId: string,
    resourceIds: string[],
    from: Date,
    to: Date,
  ): Promise<
    Array<{
      id: string;
      resourceId: string;
      startAt: Date;
      endAt: Date;
    }>
  > {
    if (resourceIds.length === 0) {
      return [];
    }
    return this.prisma.appointment.findMany({
      where: {
        tenantId,
        resourceId: { in: resourceIds },
        status: { not: AppointmentStatus.CANCELLED },
        startAt: { lt: to },
        endAt: { gt: from },
      },
      select: {
        id: true,
        resourceId: true,
        startAt: true,
        endAt: true,
      },
      orderBy: { startAt: 'asc' },
    });
  }

  async findServiceById(
    tenantId: string,
    serviceId: string,
  ): Promise<{
    id: string;
    durationMin: number;
    bufferMin: number;
    price: Prisma.Decimal;
    isActive: boolean;
  } | null> {
    return this.prisma.service.findFirst({
      where: { id: serviceId, tenantId },
      select: {
        id: true,
        durationMin: true,
        bufferMin: true,
        price: true,
        isActive: true,
      },
    });
  }

  async createWithOverlapGuard(params: {
    tenantId: string;
    customerId: string;
    resourceId: string;
    serviceId: string;
    startAt: Date;
    endAt?: Date;
    notes?: string;
    recoveredFromSlot?: boolean;
    externalBusyIntervals?: Array<{ startAt: Date; endAt: Date }>;
  }): Promise<AppointmentWithRelations> {
    return this.prisma.$transaction(async (tx) => {
      const [customer, resource, service] = await Promise.all([
        tx.customer.findFirst({
          where: { id: params.customerId, tenantId: params.tenantId },
          select: { id: true },
        }),
        tx.resource.findFirst({
          where: {
            id: params.resourceId,
            tenantId: params.tenantId,
            isActive: true,
          },
          select: { id: true, workingHoursJson: true },
        }),
        tx.service.findFirst({
          where: {
            id: params.serviceId,
            tenantId: params.tenantId,
            isActive: true,
          },
          select: {
            id: true,
            durationMin: true,
            bufferMin: true,
            price: true,
          },
        }),
      ]);

      if (!customer) {
        throw new NotFoundException('Cliente no encontrado');
      }
      if (!resource) {
        throw new NotFoundException('Recurso activo no encontrado');
      }
      if (!service) {
        throw new NotFoundException('Servicio activo no encontrado');
      }

      const endAt =
        params.endAt ??
        new Date(
          params.startAt.getTime() +
            (service.durationMin + service.bufferMin) * 60_000,
        );

      if (endAt <= params.startAt) {
        throw new BadRequestException(
          'La fecha de fin debe ser posterior a la fecha de inicio',
        );
      }

      if (
        !isIntervalWithinWorkingHours(
          resource.workingHoursJson,
          params.startAt,
          endAt,
        )
      ) {
        throw new BadRequestException(
          'El horario solicitado esta fuera de la jornada laboral del recurso',
        );
      }

      const hasExternalConflict = (params.externalBusyIntervals ?? []).some(
        (block) => block.startAt < endAt && block.endAt > params.startAt,
      );
      if (hasExternalConflict) {
        throw new ConflictException(
          'El horario entra en conflicto con un bloqueo de Google Calendar',
        );
      }

      const overlapping = await tx.appointment.findFirst({
        where: {
          tenantId: params.tenantId,
          resourceId: params.resourceId,
          status: { not: AppointmentStatus.CANCELLED },
          startAt: { lt: endAt },
          endAt: { gt: params.startAt },
        },
        select: { id: true },
      });

      if (overlapping) {
        throw new ConflictException(
          'El recurso ya tiene una cita programada que se empalma con ese horario',
        );
      }

      return tx.appointment.create({
        data: {
          tenantId: params.tenantId,
          customerId: params.customerId,
          resourceId: params.resourceId,
          serviceId: params.serviceId,
          startAt: params.startAt,
          endAt,
          status: AppointmentStatus.SCHEDULED,
          paymentStatus: AppointmentPaymentStatus.UNPAID,
          priceTotal: service.price,
          recoveredFromSlot: params.recoveredFromSlot ?? false,
          notes: params.notes?.trim() || null,
        },
        include: APPOINTMENT_INCLUDE,
      });
    });
  }

  async updateWithOverlapGuard(params: {
    tenantId: string;
    appointmentId: string;
    resourceId?: string;
    serviceId?: string;
    startAt?: Date;
    endAt?: Date;
    notes?: string;
    externalBusyIntervals?: Array<{ startAt: Date; endAt: Date }>;
  }): Promise<AppointmentWithRelations> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.appointment.findFirst({
        where: { id: params.appointmentId, tenantId: params.tenantId },
      });
      if (!existing) {
        throw new NotFoundException('Cita no encontrada');
      }

      if (
        existing.status === AppointmentStatus.CANCELLED ||
        existing.status === AppointmentStatus.COMPLETED ||
        existing.status === AppointmentStatus.NO_SHOW
      ) {
        throw new BadRequestException(
          `No se puede modificar una cita en estado ${existing.status}`,
        );
      }

      const targetResourceId = params.resourceId ?? existing.resourceId;
      const targetServiceId = params.serviceId ?? existing.serviceId;
      const targetStartAt = params.startAt ?? existing.startAt;

      const [resource, service] = await Promise.all([
        tx.resource.findFirst({
          where: {
            id: targetResourceId,
            tenantId: params.tenantId,
            isActive: true,
          },
          select: { id: true, workingHoursJson: true },
        }),
        tx.service.findFirst({
          where: {
            id: targetServiceId,
            tenantId: params.tenantId,
            isActive: true,
          },
          select: {
            id: true,
            durationMin: true,
            bufferMin: true,
            price: true,
          },
        }),
      ]);

      if (!resource) {
        throw new NotFoundException('Recurso activo no encontrado');
      }
      if (!service) {
        throw new NotFoundException('Servicio activo no encontrado');
      }

      let targetEndAt: Date;
      if (params.endAt) {
        targetEndAt = params.endAt;
      } else if (params.startAt || params.serviceId) {
        targetEndAt = new Date(
          targetStartAt.getTime() +
            (service.durationMin + service.bufferMin) * 60_000,
        );
      } else {
        targetEndAt = existing.endAt;
      }

      if (targetEndAt <= targetStartAt) {
        throw new BadRequestException(
          'La fecha de fin debe ser posterior a la fecha de inicio',
        );
      }

      if (
        !isIntervalWithinWorkingHours(
          resource.workingHoursJson,
          targetStartAt,
          targetEndAt,
        )
      ) {
        throw new BadRequestException(
          'El horario solicitado esta fuera de la jornada laboral del recurso',
        );
      }

      const hasExternalConflict = (params.externalBusyIntervals ?? []).some(
        (block) => block.startAt < targetEndAt && block.endAt > targetStartAt,
      );
      if (hasExternalConflict) {
        throw new ConflictException(
          'El horario entra en conflicto con un bloqueo de Google Calendar',
        );
      }

      const overlapping = await tx.appointment.findFirst({
        where: {
          tenantId: params.tenantId,
          id: { not: params.appointmentId },
          resourceId: targetResourceId,
          status: { not: AppointmentStatus.CANCELLED },
          startAt: { lt: targetEndAt },
          endAt: { gt: targetStartAt },
        },
        select: { id: true },
      });

      if (overlapping) {
        throw new ConflictException(
          'El recurso ya tiene una cita programada que se empalma con ese horario',
        );
      }

      return tx.appointment.update({
        where: { id: params.appointmentId },
        data: {
          resourceId: targetResourceId,
          serviceId: targetServiceId,
          startAt: targetStartAt,
          endAt: targetEndAt,
          priceTotal: params.serviceId ? service.price : existing.priceTotal,
          notes:
            params.notes !== undefined
              ? params.notes.trim() || null
              : existing.notes,
        },
        include: APPOINTMENT_INCLUDE,
      });
    });
  }

  async updateStatus(
    tenantId: string,
    appointmentId: string,
    customerId: string,
    status: AppointmentStatus,
  ): Promise<AppointmentWithRelations> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.appointment.update({
        where: { id: appointmentId },
        data: { status },
        include: APPOINTMENT_INCLUDE,
      });

      if (status === AppointmentStatus.COMPLETED) {
        await tx.customer.updateMany({
          where: { id: customerId, tenantId },
          data: {
            totalVisits: { increment: 1 },
            lastVisitAt: new Date(),
          },
        });
      }

      return updated;
    });
  }
}
