import { Injectable } from '@nestjs/common';
import {
  AppointmentStatus,
  type GoogleCalendarConnection,
  type Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

@Injectable()
export class GoogleCalendarRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findManyByTenant(
    tenantId: string,
  ): Promise<GoogleCalendarConnection[]> {
    return this.prisma.googleCalendarConnection.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findById(
    tenantId: string,
    id: string,
  ): Promise<GoogleCalendarConnection | null> {
    return this.prisma.googleCalendarConnection.findFirst({
      where: { id, tenantId },
    });
  }

  async findByIdGlobal(id: string): Promise<GoogleCalendarConnection | null> {
    return this.prisma.googleCalendarConnection.findFirst({
      where: { id },
    });
  }

  async findByWatchChannelId(
    watchChannelId: string,
  ): Promise<GoogleCalendarConnection | null> {
    return this.prisma.googleCalendarConnection.findFirst({
      where: { watchChannelId },
    });
  }

  async findConnectionForAppointment(
    tenantId: string,
    resourceId: string,
  ): Promise<GoogleCalendarConnection | null> {
    const resourceConn = await this.prisma.googleCalendarConnection.findFirst({
      where: { tenantId, resourceId },
    });
    if (resourceConn) {
      return resourceConn;
    }
    return this.prisma.googleCalendarConnection.findFirst({
      where: { tenantId, resourceId: null },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findResourceInTenant(
    tenantId: string,
    resourceId: string,
  ): Promise<{ id: string; isActive: boolean } | null> {
    return this.prisma.resource.findFirst({
      where: { id: resourceId, tenantId },
      select: { id: true, isActive: true },
    });
  }

  async upsertConnection(params: {
    tenantId: string;
    resourceId: string | null;
    googleEmail: string;
    calendarId: string;
    accessTokenEnc: string;
    refreshTokenEnc: string;
    tokenExpiresAt: Date | null;
  }): Promise<GoogleCalendarConnection> {
    const existing = await this.prisma.googleCalendarConnection.findFirst({
      where: {
        tenantId: params.tenantId,
        resourceId: params.resourceId,
      },
    });

    if (existing) {
      return this.prisma.googleCalendarConnection.update({
        where: { id: existing.id },
        data: {
          googleEmail: params.googleEmail,
          calendarId: params.calendarId,
          accessTokenEnc: params.accessTokenEnc,
          refreshTokenEnc: params.refreshTokenEnc,
          tokenExpiresAt: params.tokenExpiresAt,
        },
      });
    }

    return this.prisma.googleCalendarConnection.create({
      data: {
        tenantId: params.tenantId,
        resourceId: params.resourceId,
        googleEmail: params.googleEmail,
        calendarId: params.calendarId,
        accessTokenEnc: params.accessTokenEnc,
        refreshTokenEnc: params.refreshTokenEnc,
        tokenExpiresAt: params.tokenExpiresAt,
      },
    });
  }

  async updateTokens(
    id: string,
    data: {
      accessTokenEnc: string;
      refreshTokenEnc?: string;
      tokenExpiresAt: Date | null;
    },
  ): Promise<GoogleCalendarConnection> {
    return this.prisma.googleCalendarConnection.update({
      where: { id },
      data,
    });
  }

  async updateSyncState(
    id: string,
    data: { syncToken: string | null; lastSyncedAt: Date },
  ): Promise<GoogleCalendarConnection> {
    return this.prisma.googleCalendarConnection.update({
      where: { id },
      data,
    });
  }

  async updateWatchChannel(
    id: string,
    data: {
      watchChannelId: string | null;
      watchResourceId: string | null;
      watchChannelToken: string | null;
      watchExpiresAt: Date | null;
    },
  ): Promise<GoogleCalendarConnection> {
    return this.prisma.googleCalendarConnection.update({
      where: { id },
      data,
    });
  }

  async deleteConnection(tenantId: string, id: string): Promise<void> {
    await this.prisma.googleCalendarConnection.deleteMany({
      where: { id, tenantId },
    });
  }

  async findAppointmentForSync(tenantId: string, appointmentId: string) {
    return this.prisma.appointment.findFirst({
      where: { id: appointmentId, tenantId },
      include: {
        customer: { select: { fullName: true, phone: true, email: true } },
        resource: { select: { id: true, name: true } },
        service: { select: { name: true } },
        tenant: { select: { name: true, address: true } },
      },
    });
  }

  async setAppointmentGoogleEventId(
    tenantId: string,
    appointmentId: string,
    googleEventId: string | null,
  ): Promise<void> {
    await this.prisma.appointment.updateMany({
      where: { id: appointmentId, tenantId },
      data: { googleEventId },
    });
  }

  async findAppointmentByGoogleEventId(
    tenantId: string,
    googleEventId: string,
  ): Promise<{
    id: string;
    startAt: Date;
    endAt: Date;
    status: AppointmentStatus;
  } | null> {
    return this.prisma.appointment.findFirst({
      where: { tenantId, googleEventId },
      select: { id: true, startAt: true, endAt: true, status: true },
    });
  }

  async findKnownGoogleEventIds(tenantId: string): Promise<Set<string>> {
    const rows = await this.prisma.appointment.findMany({
      where: { tenantId, googleEventId: { not: null } },
      select: { googleEventId: true },
    });
    return new Set(
      rows
        .map((r) => r.googleEventId)
        .filter((id): id is string => Boolean(id)),
    );
  }

  async updateAppointmentFromGoogleEvent(
    tenantId: string,
    appointmentId: string,
    data: Prisma.AppointmentUpdateManyMutationInput,
  ): Promise<void> {
    await this.prisma.appointment.updateMany({
      where: { id: appointmentId, tenantId },
      data,
    });
  }
}
