import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AppointmentStatus,
  type GoogleCalendarConnection,
  SecurityEventType,
} from '@prisma/client';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { calendar_v3 } from 'googleapis/build/src/apis/calendar/v3.js';
import { oauth2_v2 } from 'googleapis/build/src/apis/oauth2/v2.js';
import { OAuth2Client } from 'googleapis-common';
import { AppConfigService } from '../../../core/config/app-config.service.js';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import { EncryptionService } from '../../../core/security/encryption.service.js';
import {
  CalendarBridgeService,
  type CalendarSyncAction,
  type ExternalBusyInterval,
} from '../../appointments/services/calendar-bridge.service.js';
import { DEFAULT_BUSINESS_TIMEZONE } from '../../appointments/utils/working-hours.util.js';
import { AuditLogService } from '../../audit-log/services/audit-log.service.js';
import { PlansService } from '../../plans/services/plans.service.js';
import { AgendaSchedulerService } from '../../scheduler/services/agenda-scheduler.service.js';
import type {
  AuthUrlResponseDto,
  GoogleCalendarConnectionResponseDto,
  GoogleCalendarSyncResultDto,
  OAuthCallbackQueryDto,
} from '../dto/google-calendar.dto.js';
import { GoogleCalendarRepository } from '../repositories/google-calendar.repository.js';

interface OAuthStatePayload {
  tenantId: string;
  userId: string;
  resourceId: string | null;
  exp: number;
}

interface CachedExternalEvent {
  id: string;
  startAt: Date;
  endAt: Date;
  summary?: string;
}

const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/userinfo.email',
];

const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

@Injectable()
export class GoogleCalendarService implements OnModuleInit {
  private readonly logger = new Logger(GoogleCalendarService.name);
  private readonly externalEventsCache = new Map<
    string,
    Map<string, CachedExternalEvent>
  >();

  constructor(
    private readonly repository: GoogleCalendarRepository,
    private readonly appConfig: AppConfigService,
    private readonly encryptionService: EncryptionService,
    private readonly plansService: PlansService,
    private readonly auditLogService: AuditLogService,
    private readonly realtimeService: RealtimeService,
    private readonly calendarBridgeService: CalendarBridgeService,
    private readonly agendaSchedulerService: AgendaSchedulerService,
  ) {}

  onModuleInit(): void {
    this.calendarBridgeService.registerOutboundSyncHandler(
      (tenantId, appointmentId, action) =>
        this.syncOutboundAppointment(tenantId, appointmentId, action),
    );
    this.calendarBridgeService.registerExternalBusyProvider(
      (tenantId, resourceId, from, to) =>
        this.getExternalBusyIntervals(tenantId, resourceId, from, to),
    );
    this.agendaSchedulerService.registerGoogleWatchRenewer(
      async (connection) => {
        await this.registerWatchChannel(connection.id);
      },
    );
  }

  async getAuthUrl(
    tenantId: string,
    userId: string,
    resourceId?: string,
  ): Promise<AuthUrlResponseDto> {
    if (resourceId) {
      await this.plansService.validateFeature(tenantId, 'google_calendar_multi');
      const resource = await this.repository.findResourceInTenant(
        tenantId,
        resourceId,
      );
      if (!resource || !resource.isActive) {
        throw new NotFoundException('Recurso activo no encontrado');
      }
    } else {
      const existing = await this.repository.findManyByTenant(tenantId);
      if (existing.length >= 1) {
        try {
          await this.plansService.validateFeature(
            tenantId,
            'google_calendar_multi',
          );
        } catch {
          throw new ForbiddenException(
            'Tu plan permite una sola conexion principal de Google Calendar. Desconecta la actual o actualiza a Plan Pro.',
          );
        }
      }
    }

    const oauth2Client = this.createOAuth2Client();
    const state = this.signState({
      tenantId,
      userId,
      resourceId: resourceId ?? null,
      exp: Date.now() + OAUTH_STATE_TTL_MS,
    });

    const url = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: GOOGLE_CALENDAR_SCOPES,
      state,
    });

    return { url, state };
  }

  async handleOAuthCallback(
    query: OAuthCallbackQueryDto,
  ): Promise<GoogleCalendarConnectionResponseDto> {
    if (query.error) {
      throw new BadRequestException(
        `Autorizacion de Google Calendar rechazada: ${query.error}`,
      );
    }
    if (!query.code || !query.state) {
      throw new BadRequestException(
        'Faltan parametros code o state en el callback de Google',
      );
    }

    const payload = this.verifyState(query.state);
    const oauth2Client = this.createOAuth2Client();
    const { tokens } = await oauth2Client.getToken(query.code);

    if (!tokens.access_token) {
      throw new BadRequestException(
        'Google no devolvio un access_token valido',
      );
    }

    oauth2Client.setCredentials(tokens);
    const oauth2Api = new oauth2_v2.Oauth2({ auth: oauth2Client });
    const userInfo = await oauth2Api.userinfo.get();
    const googleEmail = userInfo.data.email;
    if (!googleEmail) {
      throw new BadRequestException(
        'No se pudo obtener el correo electronico de la cuenta de Google',
      );
    }

    const existing = await this.repository.findManyByTenant(payload.tenantId);
    const previousMatching = existing.find(
      (c) => c.resourceId === payload.resourceId,
    );

    const refreshTokenPlain =
      tokens.refresh_token ??
      (previousMatching
        ? this.encryptionService.decrypt(previousMatching.refreshTokenEnc)
        : '');

    if (!refreshTokenPlain) {
      throw new BadRequestException(
        'Google no devolvio refresh_token; intenta reconectar otorgando acceso offline',
      );
    }

    const connection = await this.repository.upsertConnection({
      tenantId: payload.tenantId,
      resourceId: payload.resourceId,
      googleEmail,
      calendarId: 'primary',
      accessTokenEnc: this.encryptionService.encrypt(tokens.access_token),
      refreshTokenEnc: this.encryptionService.encrypt(refreshTokenPlain),
      tokenExpiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
    });

    await this.auditLogService.logEvent({
      tenantId: payload.tenantId,
      userId: payload.userId,
      eventType: SecurityEventType.SECRET_UPDATED,
      metadata: {
        provider: 'google_calendar',
        connectionId: connection.id,
        resourceId: payload.resourceId,
      },
    });

    if (this.appConfig.publicTunnelUrl) {
      try {
        await this.registerWatchChannel(connection.id);
      } catch (error: unknown) {
        this.logger.warn(
          `No se pudo registrar canal Push inicial para Google Calendar ${connection.id}: ${this.errorMessage(error)}`,
        );
      }
    }

    try {
      await this.syncConnection(payload.tenantId, connection.id);
    } catch (error: unknown) {
      this.logger.warn(
        `Sincronizacion inicial diferida para conexion ${connection.id}: ${this.errorMessage(error)}`,
      );
    }

    const refreshed =
      (await this.repository.findById(payload.tenantId, connection.id)) ??
      connection;
    return this.mapConnection(refreshed);
  }

  async listConnections(
    tenantId: string,
  ): Promise<GoogleCalendarConnectionResponseDto[]> {
    const connections = await this.repository.findManyByTenant(tenantId);
    return connections.map((c) => this.mapConnection(c));
  }

  async disconnect(tenantId: string, connectionId: string): Promise<void> {
    const connection = await this.repository.findById(tenantId, connectionId);
    if (!connection) {
      throw new NotFoundException('Conexion de Google Calendar no encontrada');
    }

    if (connection.watchChannelId && connection.watchResourceId) {
      try {
        const calendar = await this.getCalendarClient(connection);
        await calendar.channels.stop({
          requestBody: {
            id: connection.watchChannelId,
            resourceId: connection.watchResourceId,
          },
        });
      } catch (error: unknown) {
        this.logger.warn(
          `No se pudo detener canal watch ${connection.watchChannelId}: ${this.errorMessage(error)}`,
        );
      }
    }

    this.externalEventsCache.delete(connection.id);
    await this.repository.deleteConnection(tenantId, connection.id);
  }

  async registerWatchChannel(
    connectionId: string,
  ): Promise<GoogleCalendarConnection> {
    const connection = await this.repository.findByIdGlobal(connectionId);
    if (!connection) {
      throw new NotFoundException('Conexion de Google Calendar no encontrada');
    }

    const tunnelUrl = this.appConfig.publicTunnelUrl?.replace(/\/$/, '');
    if (!tunnelUrl) {
      throw new ServiceUnavailableException(
        'PUBLIC_TUNNEL_URL no configurado para registrar Push Webhooks de Google Calendar',
      );
    }

    const channelId = randomUUID();
    const channelToken = randomBytes(24).toString('hex');
    const webhookUrl = `${tunnelUrl}/api/webhooks/google-calendar`;

    const calendar = await this.getCalendarClient(connection);
    const watchRes = await calendar.events.watch({
      calendarId: connection.calendarId,
      requestBody: {
        id: channelId,
        type: 'web_hook',
        address: webhookUrl,
        token: channelToken,
      },
    });

    const expirationMs = watchRes.data.expiration
      ? Number(watchRes.data.expiration)
      : Date.now() + 6 * 24 * 60 * 60 * 1000;

    return this.repository.updateWatchChannel(connection.id, {
      watchChannelId: channelId,
      watchResourceId: watchRes.data.resourceId ?? null,
      watchChannelToken: channelToken,
      watchExpiresAt: new Date(expirationMs),
    });
  }

  async syncConnection(
    tenantId: string,
    connectionId?: string,
  ): Promise<GoogleCalendarSyncResultDto> {
    const connections = connectionId
      ? [await this.repository.findById(tenantId, connectionId)].filter(
          (c): c is GoogleCalendarConnection => Boolean(c),
        )
      : await this.repository.findManyByTenant(tenantId);

    if (connectionId && connections.length === 0) {
      throw new NotFoundException('Conexion de Google Calendar no encontrada');
    }

    const knownGoogleEventIds =
      await this.repository.findKnownGoogleEventIds(tenantId);

    let eventsProcessed = 0;
    let appointmentsUpdated = 0;

    for (const connection of connections) {
      const calendar = await this.getCalendarClient(connection);
      const eventsMap =
        this.externalEventsCache.get(connection.id) ??
        new Map<string, CachedExternalEvent>();
      let syncToken = connection.syncToken;
      let nextSyncToken: string | undefined;

      const runList = async (token: string | null) => {
        let pageToken: string | undefined;
        do {
          const response = await calendar.events.list({
            calendarId: connection.calendarId,
            syncToken: token ?? undefined,
            timeMin: token
              ? undefined
              : new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
            singleEvents: true,
            pageToken,
            maxResults: 250,
          });

          const items = response.data.items ?? [];
          for (const event of items) {
            eventsProcessed += 1;
            const changed = await this.applyIncomingEvent(
              tenantId,
              event,
              eventsMap,
              knownGoogleEventIds,
            );
            if (changed) {
              appointmentsUpdated += 1;
            }
          }

          pageToken = response.data.nextPageToken ?? undefined;
          if (response.data.nextSyncToken) {
            nextSyncToken = response.data.nextSyncToken;
          }
        } while (pageToken);
      };

      try {
        await runList(syncToken);
      } catch (error: unknown) {
        if (this.isSyncTokenExpiredError(error)) {
          syncToken = null;
          eventsMap.clear();
          await runList(null);
        } else {
          throw error;
        }
      }

      this.externalEventsCache.set(connection.id, eventsMap);
      await this.repository.updateSyncState(connection.id, {
        syncToken: nextSyncToken ?? syncToken ?? null,
        lastSyncedAt: new Date(),
      });
    }

    if (appointmentsUpdated > 0) {
      this.realtimeService.emitToTenant(
        tenantId,
        REALTIME_EVENTS.APPOINTMENT_UPDATED,
        { source: 'google_calendar', appointmentsUpdated },
      );
    }

    const totalCached = Array.from(this.externalEventsCache.values()).reduce(
      (sum, map) => sum + map.size,
      0,
    );

    return {
      connectionsSynced: connections.length,
      eventsProcessed,
      appointmentsUpdated,
      externalBusyBlocksCached: totalCached,
    };
  }

  async handlePushWebhook(headers: {
    channelId?: string;
    channelToken?: string;
    resourceState?: string;
  }): Promise<{ accepted: boolean; synced: boolean }> {
    if (!headers.channelId || !headers.channelToken) {
      throw new UnauthorizedException(
        'Faltan encabezados obligatorios de Google Calendar Push',
      );
    }

    const connection = await this.repository.findByWatchChannelId(
      headers.channelId,
    );
    if (!connection || !connection.watchChannelToken) {
      throw new UnauthorizedException('Canal de Google Calendar no reconocido');
    }

    const expectedBuf = Buffer.from(connection.watchChannelToken, 'utf8');
    const providedBuf = Buffer.from(headers.channelToken, 'utf8');
    if (
      expectedBuf.length !== providedBuf.length ||
      !timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new UnauthorizedException(
        'X-Goog-Channel-Token invalido para el webhook',
      );
    }

    if (headers.resourceState === 'sync') {
      return { accepted: true, synced: false };
    }

    await this.syncConnection(connection.tenantId, connection.id);
    return { accepted: true, synced: true };
  }

  async syncOutboundAppointment(
    tenantId: string,
    appointmentId: string,
    action: CalendarSyncAction,
  ): Promise<void> {
    const appointment = await this.repository.findAppointmentForSync(
      tenantId,
      appointmentId,
    );
    if (!appointment) {
      return;
    }

    const connection = await this.repository.findConnectionForAppointment(
      tenantId,
      appointment.resourceId,
    );
    if (!connection) {
      return;
    }

    const calendar = await this.getCalendarClient(connection);

    if (action === 'DELETE') {
      if (!appointment.googleEventId) {
        return;
      }
      await calendar.events.delete({
        calendarId: connection.calendarId,
        eventId: appointment.googleEventId,
      });
      await this.repository.setAppointmentGoogleEventId(
        tenantId,
        appointment.id,
        null,
      );
      return;
    }

    const requestBody: calendar_v3.Schema$Event = {
      summary: `${appointment.service.name} - ${appointment.customer.fullName}`,
      description: [
        `Recurso: ${appointment.resource.name}`,
        `Cliente: ${appointment.customer.fullName} (${appointment.customer.phone})`,
        appointment.notes ? `Notas: ${appointment.notes}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
      location: appointment.tenant.address ?? undefined,
      start: {
        dateTime: appointment.startAt.toISOString(),
        timeZone: DEFAULT_BUSINESS_TIMEZONE,
      },
      end: {
        dateTime: appointment.endAt.toISOString(),
        timeZone: DEFAULT_BUSINESS_TIMEZONE,
      },
    };

    if (appointment.googleEventId && action === 'UPDATE') {
      await calendar.events.patch({
        calendarId: connection.calendarId,
        eventId: appointment.googleEventId,
        requestBody,
      });
      return;
    }

    const inserted = await calendar.events.insert({
      calendarId: connection.calendarId,
      requestBody,
    });
    if (inserted.data.id) {
      await this.repository.setAppointmentGoogleEventId(
        tenantId,
        appointment.id,
        inserted.data.id,
      );
    }
  }

  async getExternalBusyIntervals(
    tenantId: string,
    resourceId: string | undefined,
    from: Date,
    to: Date,
  ): Promise<ExternalBusyInterval[]> {
    const connections = await this.repository.findManyByTenant(tenantId);
    if (connections.length === 0) {
      return [];
    }

    const relevantConnections = resourceId
      ? connections.filter(
          (c) => c.resourceId === resourceId || c.resourceId === null,
        )
      : connections;

    const knownIds = await this.repository.findKnownGoogleEventIds(tenantId);
    const intervals: ExternalBusyInterval[] = [];

    for (const conn of relevantConnections) {
      const cached = this.externalEventsCache.get(conn.id);
      if (cached) {
        for (const item of cached.values()) {
          if (
            !knownIds.has(item.id) &&
            item.startAt < to &&
            item.endAt > from
          ) {
            intervals.push({
              startAt: item.startAt,
              endAt: item.endAt,
              source: 'google_calendar',
              summary: item.summary,
            });
          }
        }
        continue;
      }

      try {
        const calendar = await this.getCalendarClient(conn);
        const listRes = await calendar.events.list({
          calendarId: conn.calendarId,
          timeMin: from.toISOString(),
          timeMax: to.toISOString(),
          singleEvents: true,
          maxResults: 100,
        });
        for (const event of listRes.data.items ?? []) {
          if (
            !event.id ||
            knownIds.has(event.id) ||
            event.status === 'cancelled' ||
            event.transparency === 'transparent'
          ) {
            continue;
          }
          const range = this.extractEventTimeRange(event);
          if (range) {
            intervals.push({
              startAt: range.startAt,
              endAt: range.endAt,
              source: 'google_calendar',
              summary: event.summary ?? undefined,
            });
          }
        }
      } catch (error: unknown) {
        this.logger.warn(
          `No se pudieron obtener eventos ocupados de Google Calendar ${conn.id}: ${this.errorMessage(error)}`,
        );
      }
    }

    return intervals;
  }

  private async applyIncomingEvent(
    tenantId: string,
    event: calendar_v3.Schema$Event,
    eventsMap: Map<string, CachedExternalEvent>,
    knownGoogleEventIds: Set<string>,
  ): Promise<boolean> {
    if (!event.id) {
      return false;
    }

    if (event.status === 'cancelled' || event.transparency === 'transparent') {
      eventsMap.delete(event.id);
      if (knownGoogleEventIds.has(event.id)) {
        const linked = await this.repository.findAppointmentByGoogleEventId(
          tenantId,
          event.id,
        );
        if (
          linked &&
          linked.status !== AppointmentStatus.CANCELLED &&
          linked.status !== AppointmentStatus.COMPLETED
        ) {
          await this.repository.updateAppointmentFromGoogleEvent(
            tenantId,
            linked.id,
            { status: AppointmentStatus.CANCELLED },
          );
          return true;
        }
      }
      return false;
    }

    const range = this.extractEventTimeRange(event);
    if (!range) {
      return false;
    }

    if (knownGoogleEventIds.has(event.id)) {
      const linked = await this.repository.findAppointmentByGoogleEventId(
        tenantId,
        event.id,
      );
      if (
        linked &&
        (linked.startAt.getTime() !== range.startAt.getTime() ||
          linked.endAt.getTime() !== range.endAt.getTime())
      ) {
        await this.repository.updateAppointmentFromGoogleEvent(
          tenantId,
          linked.id,
          { startAt: range.startAt, endAt: range.endAt },
        );
        return true;
      }
      return false;
    }

    eventsMap.set(event.id, {
      id: event.id,
      startAt: range.startAt,
      endAt: range.endAt,
      summary: event.summary ?? undefined,
    });
    return false;
  }

  private extractEventTimeRange(
    event: calendar_v3.Schema$Event,
  ): { startAt: Date; endAt: Date } | null {
    const startRaw = event.start?.dateTime ?? event.start?.date;
    const endRaw = event.end?.dateTime ?? event.end?.date;
    if (!startRaw || !endRaw) {
      return null;
    }
    const startAt = new Date(startRaw);
    const endAt = new Date(endRaw);
    if (
      Number.isNaN(startAt.getTime()) ||
      Number.isNaN(endAt.getTime()) ||
      endAt <= startAt
    ) {
      return null;
    }
    return { startAt, endAt };
  }

  private async getCalendarClient(
    connection: GoogleCalendarConnection,
  ): Promise<calendar_v3.Calendar> {
    const oauth2Client = this.createOAuth2Client();
    const accessToken = this.encryptionService.decrypt(
      connection.accessTokenEnc,
    );
    const refreshToken = this.encryptionService.decrypt(
      connection.refreshTokenEnc,
    );

    oauth2Client.setCredentials({
      access_token: accessToken,
      refresh_token: refreshToken,
      expiry_date: connection.tokenExpiresAt?.getTime(),
    });

    const isExpiring =
      connection.tokenExpiresAt !== null &&
      connection.tokenExpiresAt.getTime() <= Date.now() + 60_000;

    if (isExpiring) {
      const { credentials } = await oauth2Client.refreshAccessToken();
      if (credentials.access_token) {
        await this.repository.updateTokens(connection.id, {
          accessTokenEnc: this.encryptionService.encrypt(
            credentials.access_token,
          ),
          ...(credentials.refresh_token
            ? {
                refreshTokenEnc: this.encryptionService.encrypt(
                  credentials.refresh_token,
                ),
              }
            : {}),
          tokenExpiresAt: credentials.expiry_date
            ? new Date(credentials.expiry_date)
            : null,
        });
        oauth2Client.setCredentials(credentials);
      }
    }

    return new calendar_v3.Calendar({ auth: oauth2Client });
  }

  private createOAuth2Client(): OAuth2Client {
    const clientId = this.appConfig.googleClientId;
    const clientSecret = this.appConfig.googleClientSecret;
    const redirectUri = this.appConfig.googleRedirectUri;

    if (!clientId || !clientSecret || !redirectUri) {
      throw new ServiceUnavailableException(
        'Credenciales OAuth2 de Google Calendar no configuradas en el entorno',
      );
    }

    return new OAuth2Client(clientId, clientSecret, redirectUri);
  }

  private signState(payload: OAuthStatePayload): string {
    const data = Buffer.from(JSON.stringify(payload), 'utf8').toString(
      'base64url',
    );
    const sig = createHmac('sha256', this.getStateSigningSecret())
      .update(data)
      .digest('base64url');
    return `${data}.${sig}`;
  }

  private verifyState(state: string): OAuthStatePayload {
    const parts = state.split('.');
    if (parts.length !== 2) {
      throw new BadRequestException('Parametro state OAuth2 invalido');
    }
    const [data, sig] = parts;
    const expectedSig = createHmac('sha256', this.getStateSigningSecret())
      .update(data)
      .digest('base64url');

    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (
      sigBuf.length !== expectedBuf.length ||
      !timingSafeEqual(sigBuf, expectedBuf)
    ) {
      throw new BadRequestException('Firma de state OAuth2 invalida');
    }

    const parsed = JSON.parse(
      Buffer.from(data, 'base64url').toString('utf8'),
    ) as OAuthStatePayload;
    if (!parsed.tenantId || !parsed.userId || parsed.exp < Date.now()) {
      throw new BadRequestException('El state de OAuth2 expiro o es invalido');
    }
    return parsed;
  }

  private getStateSigningSecret(): string {
    return (
      this.appConfig.jwt2faTempSecret ??
      this.appConfig.jwtAccessSecret ??
      this.appConfig.encryptionKey ??
      'dev-google-oauth-state-secret'
    );
  }

  private isSyncTokenExpiredError(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
      return false;
    }
    const candidate = error as { code?: number; status?: number };
    return candidate.code === 410 || candidate.status === 410;
  }

  private mapConnection(
    connection: GoogleCalendarConnection,
  ): GoogleCalendarConnectionResponseDto {
    return {
      id: connection.id,
      tenantId: connection.tenantId,
      resourceId: connection.resourceId,
      googleEmail: connection.googleEmail,
      calendarId: connection.calendarId,
      tokenExpiresAt: connection.tokenExpiresAt,
      watchChannelId: connection.watchChannelId,
      watchExpiresAt: connection.watchExpiresAt,
      lastSyncedAt: connection.lastSyncedAt,
      createdAt: connection.createdAt,
      updatedAt: connection.updatedAt,
    };
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Error desconocido';
  }
}
