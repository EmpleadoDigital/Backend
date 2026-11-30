import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import {
  AppointmentPaymentStatus,
  AppointmentStatus,
  UserRole,
} from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { STANDARD_WEEKLY_HOURS } from '../../onboarding/entities/business-template.entity.js';
import { isIntervalWithinWorkingHours } from '../utils/working-hours.util.js';
import { AppointmentsService } from './appointments.service.js';
import { CalendarBridgeService } from './calendar-bridge.service.js';

describe('AppointmentsService & working-hours util', () => {
  const ownerUser: AuthenticatedUser = {
    userId: 'user-owner',
    email: 'owner@barber.mx',
    role: UserRole.OWNER,
    tenantId: 'tenant-1',
  };

  const staffUser: AuthenticatedUser = {
    userId: 'user-staff-1',
    email: 'staff@barber.mx',
    role: UserRole.STAFF,
    tenantId: 'tenant-1',
  };

  const baseAppointment = {
    id: 'appt-1',
    tenantId: 'tenant-1',
    customerId: 'cust-1',
    resourceId: 'res-1',
    serviceId: 'srv-1',
    startAt: new Date('2026-12-01T16:00:00.000Z'), // 10:00 America/Mexico_City (martes)
    endAt: new Date('2026-12-01T16:45:00.000Z'),
    status: AppointmentStatus.SCHEDULED,
    paymentStatus: AppointmentPaymentStatus.UNPAID,
    priceTotal: 250,
    amountPaid: 0,
    googleEventId: null,
    recoveredFromSlot: false,
    notes: null,
    createdAt: new Date('2026-11-25T12:00:00.000Z'),
    updatedAt: new Date('2026-11-25T12:00:00.000Z'),
    customer: { id: 'cust-1', fullName: 'Juan Perez', phone: '+525512345678' },
    resource: { id: 'res-1', name: 'Silla 1', userId: 'user-staff-1' },
    service: { id: 'srv-1', name: 'Corte Clasico' },
  };

  const createService = () => {
    const appointmentsRepository = {
      findMany: vi.fn(),
      findById: vi.fn(),
      findResourceById: vi.fn(),
      findServiceById: vi.fn().mockResolvedValue({
        id: 'srv-1',
        durationMin: 45,
        bufferMin: 0,
        price: 250,
        isActive: true,
      }),
      createWithOverlapGuard: vi.fn().mockResolvedValue(baseAppointment),
      updateWithOverlapGuard: vi.fn(),
      updateStatus: vi.fn(),
    };

    const realtimeService = {
      emitToTenant: vi.fn(),
    };

    const calendarBridgeService = new CalendarBridgeService();
    const syncSpy = vi.fn().mockResolvedValue(undefined);
    calendarBridgeService.registerOutboundSyncHandler(syncSpy);

    const service = new AppointmentsService(
      appointmentsRepository as never,
      realtimeService as never,
      calendarBridgeService,
    );

    return {
      service,
      appointmentsRepository,
      realtimeService,
      syncSpy,
    };
  };

  it('valida intervalos dentro y fuera de jornada laboral en America/Mexico_City', () => {
    // 2026-12-01 es martes: 10:00 - 11:00 hora Ciudad de Mexico (16:00Z - 17:00Z)
    expect(
      isIntervalWithinWorkingHours(
        STANDARD_WEEKLY_HOURS,
        new Date('2026-12-01T16:00:00.000Z'),
        new Date('2026-12-01T17:00:00.000Z'),
      ),
    ).toBe(true);

    // 2026-12-06 es domingo (descanso en horario estandar)
    expect(
      isIntervalWithinWorkingHours(
        STANDARD_WEEKLY_HOURS,
        new Date('2026-12-06T16:00:00.000Z'),
        new Date('2026-12-06T17:00:00.000Z'),
      ),
    ).toBe(false);
  });

  it('crea cita, emite evento WebSocket appointment:created y notifica sync', async () => {
    const { service, realtimeService, syncSpy } = createService();

    const result = await service.create('tenant-1', {
      customerId: 'cust-1',
      resourceId: 'res-1',
      serviceId: 'srv-1',
      startAt: '2026-12-01T10:00:00-06:00',
    });

    expect(result.id).toBe('appt-1');
    expect(result.priceTotal).toBe(250);
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'tenant-1',
      'appointment:created',
      expect.objectContaining({
        appointment: expect.objectContaining({ id: 'appt-1' }),
      }),
    );
    expect(syncSpy).toHaveBeenCalledWith('tenant-1', 'appt-1', 'CREATE');
  });

  it('propaga ConflictException cuando ocurre un empalme', async () => {
    const { service, appointmentsRepository } = createService();
    appointmentsRepository.createWithOverlapGuard.mockRejectedValue(
      new ConflictException('Empalme detectado'),
    );

    await expect(
      service.create('tenant-1', {
        customerId: 'cust-1',
        resourceId: 'res-1',
        serviceId: 'srv-1',
        startAt: '2026-12-01T10:00:00-06:00',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rechaza transicion de estado invalida en la maquina de estados', async () => {
    const { service, appointmentsRepository } = createService();
    appointmentsRepository.findById.mockResolvedValue({
      ...baseAppointment,
      status: AppointmentStatus.CANCELLED,
    });

    await expect(
      service.updateStatus(
        ownerUser,
        'tenant-1',
        'appt-1',
        AppointmentStatus.CONFIRMED,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('restringe a STAFF a COMPLETED/NO_SHOW y solo en su propio recurso', async () => {
    const { service, appointmentsRepository, realtimeService, syncSpy } =
      createService();
    appointmentsRepository.findById.mockResolvedValue(baseAppointment);
    appointmentsRepository.updateStatus.mockResolvedValue({
      ...baseAppointment,
      status: AppointmentStatus.COMPLETED,
    });

    const completed = await service.updateStatus(
      staffUser,
      'tenant-1',
      'appt-1',
      AppointmentStatus.COMPLETED,
    );
    expect(completed.status).toBe(AppointmentStatus.COMPLETED);
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'tenant-1',
      'appointment:updated',
      expect.any(Object),
    );
    expect(syncSpy).toHaveBeenCalledWith('tenant-1', 'appt-1', 'UPDATE');

    await expect(
      service.updateStatus(
        staffUser,
        'tenant-1',
        'appt-1',
        AppointmentStatus.CANCELLED,
      ),
    ).rejects.toThrow(ForbiddenException);

    appointmentsRepository.findById.mockResolvedValue({
      ...baseAppointment,
      resource: { id: 'res-2', name: 'Silla 2', userId: 'other-user' },
    });
    await expect(
      service.updateStatus(
        staffUser,
        'tenant-1',
        'appt-1',
        AppointmentStatus.NO_SHOW,
      ),
    ).rejects.toThrow(ForbiddenException);
  });
});
