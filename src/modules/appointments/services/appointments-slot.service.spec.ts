import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import { AppointmentsSlotService } from './appointments-slot.service.js';
import { CalendarBridgeService } from './calendar-bridge.service.js';

describe('AppointmentsSlotService', () => {
  const mondayHours = {
    monday: [
      { start: '09:00', end: '12:00' },
      { start: '13:00', end: '15:00' },
    ],
    tuesday: [],
    wednesday: [],
    thursday: [],
    friday: [],
    saturday: [],
    sunday: [],
  };

  const createService = () => {
    const appointmentsRepository = {
      findServiceById: vi.fn().mockResolvedValue({
        id: 'srv-1',
        durationMin: 60,
        bufferMin: 0,
        price: 200,
        isActive: true,
      }),
      findResourceById: vi.fn(),
      findActiveResources: vi.fn().mockResolvedValue([
        {
          id: 'res-1',
          name: 'Silla 1',
          userId: 'user-staff-1',
          workingHoursJson: mondayHours,
        },
      ]),
      findActiveAppointmentsForResourcesInWindow: vi.fn().mockResolvedValue([]),
    };

    const calendarBridgeService = new CalendarBridgeService();
    const service = new AppointmentsSlotService(
      appointmentsRepository as never,
      calendarBridgeService,
    );

    return { service, appointmentsRepository, calendarBridgeService };
  };

  it('calcula huecos exactos respetando jornada dividida (inicio/fin y comida)', async () => {
    const { service } = createService();

    // 2026-12-07 es lunes
    const result = await service.findFreeSlots('tenant-1', {
      date: '2026-12-07',
      serviceId: 'srv-1',
    });

    expect(result.slots.map((s) => `${s.startTimeLocal}-${s.endTimeLocal}`)).toEqual([
      '09:00-10:00',
      '10:00-11:00',
      '11:00-12:00',
      '13:00-14:00',
      '14:00-15:00',
    ]);
  });

  it('descuenta citas activas y bloqueos de Google Calendar, pero libera huecos de canceladas', async () => {
    const { service, appointmentsRepository, calendarBridgeService } =
      createService();

    // Cita activa 10:00 - 11:00 MX (16:00Z - 17:00Z)
    appointmentsRepository.findActiveAppointmentsForResourcesInWindow.mockResolvedValue([
      {
        id: 'appt-1',
        resourceId: 'res-1',
        startAt: new Date('2026-12-07T16:00:00.000Z'),
        endAt: new Date('2026-12-07T17:00:00.000Z'),
      },
    ]);

    // Bloqueo externo de Google Calendar 13:00 - 14:00 MX (19:00Z - 20:00Z)
    calendarBridgeService.registerExternalBusyProvider(async () => [
      {
        startAt: new Date('2026-12-07T19:00:00.000Z'),
        endAt: new Date('2026-12-07T20:00:00.000Z'),
        source: 'google_calendar',
      },
    ]);

    const first = await service.findFreeSlots('tenant-1', {
      date: '2026-12-07',
      serviceId: 'srv-1',
    });

    expect(first.slots.map((s) => `${s.startTimeLocal}-${s.endTimeLocal}`)).toEqual([
      '09:00-10:00',
      '11:00-12:00',
      '14:00-15:00',
    ]);

    // Si la cita se cancela ya no viene en findActiveAppointmentsForResourcesInWindow
    appointmentsRepository.findActiveAppointmentsForResourcesInWindow.mockResolvedValue([]);
    const afterCancel = await service.findFreeSlots('tenant-1', {
      date: '2026-12-07',
      serviceId: 'srv-1',
    });
    expect(afterCancel.slots.map((s) => s.startTimeLocal)).toContain('10:00');
  });

  it('soporta multiples recursos y restringe STAFF a su propio recurso', async () => {
    const { service, appointmentsRepository } = createService();
    appointmentsRepository.findActiveResources.mockResolvedValue([
      {
        id: 'res-1',
        name: 'Silla 1',
        userId: 'user-staff-1',
        workingHoursJson: mondayHours,
      },
      {
        id: 'res-2',
        name: 'Silla 2',
        userId: 'user-staff-2',
        workingHoursJson: {
          ...mondayHours,
          monday: [{ start: '09:00', end: '10:00' }],
        },
      },
    ]);

    const ownerResult = await service.findFreeSlots('tenant-1', {
      date: '2026-12-07',
      serviceId: 'srv-1',
    });
    expect(ownerResult.resourcesCount).toBe(2);
    expect(ownerResult.slots.some((s) => s.resourceId === 'res-2')).toBe(true);

    const staffUser: AuthenticatedUser = {
      userId: 'user-staff-1',
      email: 'staff@barber.mx',
      role: UserRole.STAFF,
      tenantId: 'tenant-1',
    };
    appointmentsRepository.findResourceById.mockResolvedValue({
      id: 'res-2',
      name: 'Silla 2',
      userId: 'user-staff-2',
      isActive: true,
      workingHoursJson: mondayHours,
    });

    await expect(
      service.findFreeSlots(
        'tenant-1',
        {
          date: '2026-12-07',
          serviceId: 'srv-1',
          resourceId: 'res-2',
        },
        staffUser,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('lanza NotFoundException si el servicio no existe o esta inactivo', async () => {
    const { service, appointmentsRepository } = createService();
    appointmentsRepository.findServiceById.mockResolvedValue(null);

    await expect(
      service.findFreeSlots('tenant-1', {
        date: '2026-12-07',
        serviceId: 'srv-missing',
      }),
    ).rejects.toThrow(NotFoundException);
  });
});
