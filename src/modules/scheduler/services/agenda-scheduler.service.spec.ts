import { AppointmentStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { AgendaSchedulerService } from './agenda-scheduler.service.js';

describe('AgendaSchedulerService', () => {
  const createService = () => {
    const schedulerRepository = {
      findUpcomingReminderCandidates: vi.fn().mockResolvedValue([]),
      claimAppointmentReminder: vi.fn().mockResolvedValue(true),
      findOverdueAppointments: vi.fn().mockResolvedValue([]),
      markAppointmentNoShow: vi.fn().mockResolvedValue(true),
      findExpiringGoogleWatchConnections: vi.fn().mockResolvedValue([]),
    };
    const realtimeService = {
      emitToTenant: vi.fn(),
    };

    const service = new AgendaSchedulerService(
      schedulerRepository as never,
      realtimeService as never,
    );

    return { service, schedulerRepository, realtimeService };
  };

  it('procesa recordatorios 24h de manera idempotente y sin duplicar envios', async () => {
    const { service, schedulerRepository, realtimeService } = createService();
    const dispatcher = vi.fn().mockResolvedValue(undefined);
    service.registerReminderDispatcher(dispatcher);

    schedulerRepository.findUpcomingReminderCandidates.mockResolvedValue([
      {
        id: 'appt-1',
        tenantId: 'tenant-1',
        startAt: new Date('2026-12-02T16:00:00Z'),
        endAt: new Date('2026-12-02T16:45:00Z'),
        customer: { id: 'c1', fullName: 'Ana', phone: '+525511112222' },
        service: { id: 's1', name: 'Corte' },
        resource: { id: 'r1', name: 'Silla 1' },
      },
      {
        id: 'appt-2',
        tenantId: 'tenant-1',
        startAt: new Date('2026-12-02T17:00:00Z'),
        endAt: new Date('2026-12-02T17:45:00Z'),
        customer: { id: 'c2', fullName: 'Luis', phone: '+525533334444' },
        service: { id: 's1', name: 'Corte' },
        resource: { id: 'r1', name: 'Silla 1' },
      },
    ]);

    // Segundo registro ya reclamado por otro ciclo
    schedulerRepository.claimAppointmentReminder
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    const summary = await service.processUpcomingReminders(
      new Date('2026-12-01T17:00:00Z'),
    );

    expect(summary).toEqual({ scanned: 2, processed: 1, errors: 0 });
    expect(dispatcher).toHaveBeenCalledTimes(1);
    expect(realtimeService.emitToTenant).toHaveBeenCalledWith(
      'tenant-1',
      'appointment:updated',
      expect.objectContaining({
        appointment: {
          id: 'appt-1',
          status: AppointmentStatus.CONFIRMATION_SENT,
        },
        reminder24h: true,
      }),
    );
  });

  it('marca citas vencidas sin confirmar como NO_SHOW y alerta citas confirmadas vencidas', async () => {
    const { service, schedulerRepository, realtimeService } = createService();

    schedulerRepository.findOverdueAppointments.mockResolvedValue([
      {
        id: 'appt-overdue-1',
        tenantId: 'tenant-1',
        status: AppointmentStatus.SCHEDULED,
        startAt: new Date('2026-12-01T14:00:00Z'),
        endAt: new Date('2026-12-01T15:00:00Z'),
      },
      {
        id: 'appt-overdue-2',
        tenantId: 'tenant-1',
        status: AppointmentStatus.CONFIRMED,
        startAt: new Date('2026-12-01T14:00:00Z'),
        endAt: new Date('2026-12-01T15:00:00Z'),
      },
    ]);

    const summary = await service.processOverdueAppointments(
      new Date('2026-12-01T16:00:00Z'),
    );

    expect(summary).toEqual({ scanned: 2, markedNoShow: 1, alerted: 1 });
    expect(schedulerRepository.markAppointmentNoShow).toHaveBeenCalledWith(
      'appt-overdue-1',
      'tenant-1',
    );
    expect(realtimeService.emitToTenant).toHaveBeenCalledTimes(2);
  });

  it('renueva Google Watch proximos a expirar sin detener el scheduler ante errores', async () => {
    const { service, schedulerRepository } = createService();
    const renewer = vi
      .fn()
      .mockRejectedValueOnce(new Error('Google API 503'))
      .mockResolvedValueOnce(undefined);
    service.registerGoogleWatchRenewer(renewer);

    schedulerRepository.findExpiringGoogleWatchConnections.mockResolvedValue([
      {
        id: 'conn-1',
        tenantId: 'tenant-1',
        resourceId: null,
        calendarId: 'primary',
        watchChannelId: 'ch-1',
        watchResourceId: 'wr-1',
        watchExpiresAt: new Date('2026-12-02T10:00:00Z'),
      },
      {
        id: 'conn-2',
        tenantId: 'tenant-2',
        resourceId: 'res-2',
        calendarId: 'cal-2',
        watchChannelId: 'ch-2',
        watchResourceId: 'wr-2',
        watchExpiresAt: new Date('2026-12-02T11:00:00Z'),
      },
    ]);

    const summary = await service.renewExpiringGoogleWatches(
      new Date('2026-12-01T12:00:00Z'),
    );

    expect(summary).toEqual({ scanned: 2, renewed: 1, errors: 1 });
    expect(renewer).toHaveBeenCalledTimes(2);
  });
});
