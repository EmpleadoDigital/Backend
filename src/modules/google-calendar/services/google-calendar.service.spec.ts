import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AppointmentStatus, SecurityEventType } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { CalendarBridgeService } from '../../appointments/services/calendar-bridge.service.js';
import { GoogleCalendarService } from './google-calendar.service.js';

const calendarMocks = vi.hoisted(() => ({
  generateAuthUrl: vi
    .fn()
    .mockImplementation(({ state }: { state: string }) =>
      `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(state)}`,
    ),
  getToken: vi.fn().mockResolvedValue({
    tokens: {
      access_token: 'ya29.real-access',
      refresh_token: '1//real-refresh',
      expiry_date: Date.now() + 3600_000,
    },
  }),
  setCredentials: vi.fn(),
  userinfoGet: vi
    .fn()
    .mockResolvedValue({ data: { email: 'dueno@barber.mx' } }),
  eventsList: vi.fn().mockResolvedValue({
    data: {
      items: [
        {
          id: 'gcal-ext-1',
          summary: 'Bloqueo personal',
          status: 'confirmed',
          start: { dateTime: '2026-12-01T18:00:00Z' },
          end: { dateTime: '2026-12-01T19:00:00Z' },
        },
      ],
      nextSyncToken: 'sync-tok-2',
    },
  }),
  eventsInsert: vi.fn().mockResolvedValue({ data: { id: 'gcal-appt-99' } }),
  eventsPatch: vi.fn().mockResolvedValue({ data: { id: 'gcal-appt-99' } }),
  eventsDelete: vi.fn().mockResolvedValue({}),
  eventsWatch: vi.fn().mockResolvedValue({
    data: { resourceId: 'watch-res-1', expiration: String(Date.now() + 86400_000) },
  }),
  channelsStop: vi.fn().mockResolvedValue({}),
}));

vi.mock('googleapis-common', () => ({
  OAuth2Client: vi.fn().mockImplementation(function MockOAuth2() {
    return {
      generateAuthUrl: calendarMocks.generateAuthUrl,
      getToken: calendarMocks.getToken,
      setCredentials: calendarMocks.setCredentials,
    };
  }),
}));

vi.mock('googleapis/build/src/apis/oauth2/v2.js', () => ({
  oauth2_v2: {
    Oauth2: vi.fn().mockImplementation(function MockOauth2Api() {
      return {
        userinfo: { get: calendarMocks.userinfoGet },
      };
    }),
  },
}));

vi.mock('googleapis/build/src/apis/calendar/v3.js', () => ({
  calendar_v3: {
    Calendar: vi.fn().mockImplementation(function MockCalendarApi() {
      return {
        events: {
          list: calendarMocks.eventsList,
          insert: calendarMocks.eventsInsert,
          patch: calendarMocks.eventsPatch,
          delete: calendarMocks.eventsDelete,
          watch: calendarMocks.eventsWatch,
        },
        channels: {
          stop: calendarMocks.channelsStop,
        },
      };
    }),
  },
}));

describe('GoogleCalendarService', () => {
  const savedConn = {
    id: 'conn-1',
    tenantId: 'tenant-1',
    resourceId: null,
    googleEmail: 'dueno@barber.mx',
    calendarId: 'primary',
    accessTokenEnc: 'enc:ya29.real-access',
    refreshTokenEnc: 'enc:1//real-refresh',
    tokenExpiresAt: new Date(Date.now() + 3600_000),
    syncToken: null,
    watchChannelId: 'ch-1',
    watchResourceId: 'watch-res-1',
    watchChannelToken: 'secret-channel-token',
    watchExpiresAt: new Date(Date.now() + 86400_000),
    lastSyncedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const createService = () => {
    const repository = {
      findManyByTenant: vi.fn().mockResolvedValue([]),
      findById: vi.fn().mockResolvedValue(savedConn),
      findByIdGlobal: vi.fn().mockResolvedValue(savedConn),
      findByWatchChannelId: vi.fn().mockResolvedValue(savedConn),
      findConnectionForAppointment: vi.fn().mockResolvedValue(savedConn),
      findResourceInTenant: vi
        .fn()
        .mockResolvedValue({ id: 'res-1', isActive: true }),
      upsertConnection: vi.fn().mockResolvedValue(savedConn),
      updateTokens: vi.fn().mockResolvedValue(savedConn),
      updateSyncState: vi.fn().mockResolvedValue(savedConn),
      updateWatchChannel: vi.fn().mockResolvedValue(savedConn),
      deleteConnection: vi.fn().mockResolvedValue(undefined),
      findAppointmentForSync: vi.fn(),
      setAppointmentGoogleEventId: vi.fn().mockResolvedValue(undefined),
      findAppointmentByGoogleEventId: vi.fn().mockResolvedValue(null),
      findKnownGoogleEventIds: vi.fn().mockResolvedValue(new Set<string>()),
      updateAppointmentFromGoogleEvent: vi.fn().mockResolvedValue(undefined),
    };

    const appConfig = {
      googleClientId: 'google-client-id',
      googleClientSecret: 'google-client-secret',
      googleRedirectUri: 'http://localhost:3001/api/integrations/google-calendar/callback',
      publicTunnelUrl: undefined,
      jwt2faTempSecret: 'test-hmac-secret-32-chars-minimum!!',
    };

    const encryptionService = {
      encrypt: vi.fn((val: string) => `enc:${val}`),
      decrypt: vi.fn((val: string) => val.replace(/^enc:/, '')),
    };

    const plansService = {
      validateFeature: vi.fn().mockResolvedValue(undefined),
    };

    const auditLogService = {
      logEvent: vi.fn().mockResolvedValue(undefined),
    };

    const realtimeService = {
      emitToTenant: vi.fn(),
    };

    const calendarBridgeService = new CalendarBridgeService();
    const agendaSchedulerService = {
      registerGoogleWatchRenewer: vi.fn(),
    };

    const service = new GoogleCalendarService(
      repository as never,
      appConfig as never,
      encryptionService as never,
      plansService as never,
      auditLogService as never,
      realtimeService as never,
      calendarBridgeService,
      agendaSchedulerService as never,
    );

    return {
      service,
      repository,
      encryptionService,
      plansService,
      auditLogService,
      calendarBridgeService,
      agendaSchedulerService,
    };
  };

  it('genera authUrl firmada y bloquea multicalendario cuando Plan BASIC ya tiene 1 conexion', async () => {
    const { service, repository, plansService } = createService();

    const ok = await service.getAuthUrl('tenant-1', 'user-1');
    expect(ok.url).toContain('accounts.google.com');
    expect(ok.state).toContain('.');

    repository.findManyByTenant.mockResolvedValue([savedConn]);
    plansService.validateFeature.mockRejectedValue(
      new ForbiddenException('Plan Pro requerido'),
    );

    await expect(
      service.getAuthUrl('tenant-1', 'user-1', 'res-1'),
    ).rejects.toThrow(ForbiddenException);
    await expect(service.getAuthUrl('tenant-1', 'user-1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('intercambia code OAuth2, cifra tokens con AES-256-GCM y registra auditoria', async () => {
    const { service, repository, encryptionService, auditLogService } =
      createService();

    const { state } = await service.getAuthUrl('tenant-1', 'user-1');
    const conn = await service.handleOAuthCallback({ code: 'auth-code', state });

    expect(conn.googleEmail).toBe('dueno@barber.mx');
    expect(encryptionService.encrypt).toHaveBeenCalledWith('ya29.real-access');
    expect(encryptionService.encrypt).toHaveBeenCalledWith('1//real-refresh');
    expect(repository.upsertConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        accessTokenEnc: 'enc:ya29.real-access',
        refreshTokenEnc: 'enc:1//real-refresh',
      }),
    );
    expect(auditLogService.logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        eventType: SecurityEventType.SECRET_UPDATED,
      }),
    );
  });

  it('valida X-Goog-Channel-Token en webhooks y sincroniza cache de bloqueos externos', async () => {
    const { service, repository } = createService();

    await expect(
      service.handlePushWebhook({
        channelId: 'ch-1',
        channelToken: 'token-invalido',
        resourceState: 'exists',
      }),
    ).rejects.toThrow(UnauthorizedException);

    const syncPing = await service.handlePushWebhook({
      channelId: 'ch-1',
      channelToken: 'secret-channel-token',
      resourceState: 'sync',
    });
    expect(syncPing).toEqual({ accepted: true, synced: false });

    const existsRes = await service.handlePushWebhook({
      channelId: 'ch-1',
      channelToken: 'secret-channel-token',
      resourceState: 'exists',
    });
    expect(existsRes).toEqual({ accepted: true, synced: true });
    expect(repository.updateSyncState).toHaveBeenCalledWith(
      'conn-1',
      expect.objectContaining({ syncToken: 'sync-tok-2' }),
    );

    repository.findManyByTenant.mockResolvedValue([savedConn]);
    const blocks = await service.getExternalBusyIntervals(
      'tenant-1',
      undefined,
      new Date('2026-12-01T17:00:00Z'),
      new Date('2026-12-01T20:00:00Z'),
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0].summary).toBe('Bloqueo personal');
  });

  it('sincroniza cita local hacia Google Calendar y guarda googleEventId', async () => {
    const { service, repository, calendarBridgeService, agendaSchedulerService } =
      createService();
    service.onModuleInit();
    expect(agendaSchedulerService.registerGoogleWatchRenewer).toHaveBeenCalled();

    repository.findAppointmentForSync.mockResolvedValue({
      id: 'appt-1',
      tenantId: 'tenant-1',
      resourceId: 'res-1',
      startAt: new Date('2026-12-01T16:00:00Z'),
      endAt: new Date('2026-12-01T16:45:00Z'),
      status: AppointmentStatus.SCHEDULED,
      googleEventId: null,
      notes: 'Cliente puntual',
      customer: { fullName: 'Carlos', phone: '+525511112222', email: null },
      resource: { id: 'res-1', name: 'Silla 1' },
      service: { name: 'Corte' },
      tenant: { name: 'Barberia Centro', address: 'Reforma 100' },
    });

    await service.syncOutboundAppointment('tenant-1', 'appt-1', 'CREATE');

    expect(calendarMocks.eventsInsert).toHaveBeenCalled();
    expect(repository.setAppointmentGoogleEventId).toHaveBeenCalledWith(
      'tenant-1',
      'appt-1',
      'gcal-appt-99',
    );
    expect(calendarBridgeService).toBeDefined();
  });
});
