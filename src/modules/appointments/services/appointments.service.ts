import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentStatus, UserRole } from '@prisma/client';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import type {
  AppointmentQueryDto,
  AppointmentResponseDto,
  CreateAppointmentDto,
  PaginatedAppointmentsResponseDto,
  UpdateAppointmentDto,
} from '../dto/appointments.dto.js';
import { canTransitionAppointmentStatus } from '../entities/appointment-state-machine.js';
import {
  AppointmentsRepository,
  type AppointmentWithRelations,
} from '../repositories/appointments.repository.js';
import { CalendarBridgeService } from './calendar-bridge.service.js';

const STAFF_ALLOWED_TARGET_STATUSES: readonly AppointmentStatus[] = [
  AppointmentStatus.COMPLETED,
  AppointmentStatus.NO_SHOW,
];

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly appointmentsRepository: AppointmentsRepository,
    private readonly realtimeService: RealtimeService,
    private readonly calendarBridgeService: CalendarBridgeService,
  ) {}

  async list(
    user: AuthenticatedUser,
    tenantId: string,
    query: AppointmentQueryDto,
  ): Promise<PaginatedAppointmentsResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;

    if (user.role === UserRole.STAFF && query.resourceId) {
      const resource = await this.appointmentsRepository.findResourceById(
        tenantId,
        query.resourceId,
      );
      if (!resource || resource.userId !== user.userId) {
        throw new ForbiddenException(
          'Solo puedes consultar citas asignadas a tu recurso',
        );
      }
    }

    const { items, total } = await this.appointmentsRepository.findMany(
      tenantId,
      query,
      user.role === UserRole.STAFF ? user.userId : undefined,
    );

    return {
      data: items.map((item) => this.mapAppointment(item)),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getById(
    user: AuthenticatedUser,
    tenantId: string,
    appointmentId: string,
  ): Promise<AppointmentResponseDto> {
    const appointment = await this.appointmentsRepository.findById(
      tenantId,
      appointmentId,
    );
    if (!appointment) {
      throw new NotFoundException('Cita no encontrada');
    }

    if (
      user.role === UserRole.STAFF &&
      appointment.resource.userId !== user.userId
    ) {
      throw new ForbiddenException(
        'Solo puedes consultar citas asignadas a tu recurso',
      );
    }

    return this.mapAppointment(appointment);
  }

  async create(
    tenantId: string,
    dto: CreateAppointmentDto,
  ): Promise<AppointmentResponseDto> {
    const startAt = new Date(dto.startAt);
    const service = await this.appointmentsRepository.findServiceById(
      tenantId,
      dto.serviceId,
    );
    const estimatedEndAt = dto.endAt
      ? new Date(dto.endAt)
      : new Date(
          startAt.getTime() +
            ((service?.durationMin ?? 60) + (service?.bufferMin ?? 0)) * 60_000,
        );

    const externalBusyIntervals =
      await this.calendarBridgeService.getExternalBusyIntervals(
        tenantId,
        dto.resourceId,
        startAt,
        estimatedEndAt,
      );

    const created = await this.appointmentsRepository.createWithOverlapGuard({
      tenantId,
      customerId: dto.customerId,
      resourceId: dto.resourceId,
      serviceId: dto.serviceId,
      startAt,
      endAt: dto.endAt ? new Date(dto.endAt) : undefined,
      notes: dto.notes,
      recoveredFromSlot: dto.recoveredFromSlot,
      externalBusyIntervals,
    });

    const mapped = this.mapAppointment(created);
    this.realtimeService.emitToTenant(
      tenantId,
      REALTIME_EVENTS.APPOINTMENT_CREATED,
      { appointment: mapped },
    );
    this.calendarBridgeService.notifyAppointmentChanged(
      tenantId,
      created.id,
      'CREATE',
    );

    return mapped;
  }

  async update(
    tenantId: string,
    appointmentId: string,
    dto: UpdateAppointmentDto,
  ): Promise<AppointmentResponseDto> {
    const existing = await this.appointmentsRepository.findById(
      tenantId,
      appointmentId,
    );
    if (!existing) {
      throw new NotFoundException('Cita no encontrada');
    }

    const targetResourceId = dto.resourceId ?? existing.resourceId;
    const targetStartAt = dto.startAt ? new Date(dto.startAt) : existing.startAt;
    let windowEndAt = dto.endAt ? new Date(dto.endAt) : existing.endAt;
    if (!dto.endAt && (dto.startAt || dto.serviceId)) {
      const targetService = await this.appointmentsRepository.findServiceById(
        tenantId,
        dto.serviceId ?? existing.serviceId,
      );
      windowEndAt = new Date(
        targetStartAt.getTime() +
          ((targetService?.durationMin ?? 60) +
            (targetService?.bufferMin ?? 0)) *
            60_000,
      );
    }

    const externalBusyIntervals =
      await this.calendarBridgeService.getExternalBusyIntervals(
        tenantId,
        targetResourceId,
        targetStartAt,
        windowEndAt,
      );

    const updated = await this.appointmentsRepository.updateWithOverlapGuard({
      tenantId,
      appointmentId,
      resourceId: dto.resourceId,
      serviceId: dto.serviceId,
      startAt: dto.startAt ? new Date(dto.startAt) : undefined,
      endAt: dto.endAt ? new Date(dto.endAt) : undefined,
      notes: dto.notes,
      externalBusyIntervals,
    });

    const mapped = this.mapAppointment(updated);
    this.realtimeService.emitToTenant(
      tenantId,
      REALTIME_EVENTS.APPOINTMENT_UPDATED,
      { appointment: mapped },
    );
    this.calendarBridgeService.notifyAppointmentChanged(
      tenantId,
      updated.id,
      'UPDATE',
    );

    return mapped;
  }

  async updateStatus(
    user: AuthenticatedUser,
    tenantId: string,
    appointmentId: string,
    targetStatus: AppointmentStatus,
  ): Promise<AppointmentResponseDto> {
    const existing = await this.appointmentsRepository.findById(
      tenantId,
      appointmentId,
    );
    if (!existing) {
      throw new NotFoundException('Cita no encontrada');
    }

    if (user.role === UserRole.STAFF) {
      if (existing.resource.userId !== user.userId) {
        throw new ForbiddenException(
          'Solo puedes cambiar el estado de citas asignadas a tu recurso',
        );
      }
      if (!STAFF_ALLOWED_TARGET_STATUSES.includes(targetStatus)) {
        throw new ForbiddenException(
          'El rol STAFF solo puede marcar citas como COMPLETED o NO_SHOW',
        );
      }
    }

    if (!canTransitionAppointmentStatus(existing.status, targetStatus)) {
      throw new BadRequestException(
        `Transicion de estado invalida: ${existing.status} -> ${targetStatus}`,
      );
    }

    const updated = await this.appointmentsRepository.updateStatus(
      tenantId,
      appointmentId,
      existing.customerId,
      targetStatus,
    );

    const mapped = this.mapAppointment(updated);
    this.realtimeService.emitToTenant(
      tenantId,
      REALTIME_EVENTS.APPOINTMENT_UPDATED,
      { appointment: mapped },
    );
    this.calendarBridgeService.notifyAppointmentChanged(
      tenantId,
      updated.id,
      targetStatus === AppointmentStatus.CANCELLED ? 'DELETE' : 'UPDATE',
    );

    return mapped;
  }

  private mapAppointment(
    appointment: AppointmentWithRelations,
  ): AppointmentResponseDto {
    return {
      id: appointment.id,
      tenantId: appointment.tenantId,
      customerId: appointment.customerId,
      resourceId: appointment.resourceId,
      serviceId: appointment.serviceId,
      startAt: appointment.startAt,
      endAt: appointment.endAt,
      status: appointment.status,
      paymentStatus: appointment.paymentStatus,
      priceTotal: Number(appointment.priceTotal),
      amountPaid: Number(appointment.amountPaid),
      googleEventId: appointment.googleEventId,
      recoveredFromSlot: appointment.recoveredFromSlot,
      notes: appointment.notes,
      createdAt: appointment.createdAt,
      updatedAt: appointment.updatedAt,
      customer: appointment.customer,
      resource: {
        id: appointment.resource.id,
        name: appointment.resource.name,
      },
      service: appointment.service,
    };
  }
}
