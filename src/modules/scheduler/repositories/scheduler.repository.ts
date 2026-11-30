import { Injectable } from '@nestjs/common';
import {
  AppointmentStatus,
  PlanCode,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service.js';

export interface ReminderCandidate {
  id: string;
  tenantId: string;
  startAt: Date;
  endAt: Date;
  customer: {
    id: string;
    fullName: string;
    phone: string;
  };
  service: {
    id: string;
    name: string;
  };
  resource: {
    id: string;
    name: string;
  };
}

export interface OverdueAppointmentCandidate {
  id: string;
  tenantId: string;
  status: AppointmentStatus;
  startAt: Date;
  endAt: Date;
}

export interface ExpiringWatchConnection {
  id: string;
  tenantId: string;
  resourceId: string | null;
  calendarId: string;
  watchChannelId: string | null;
  watchResourceId: string | null;
  watchExpiresAt: Date | null;
}

@Injectable()
export class SchedulerRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findUpcomingReminderCandidates(
    now: Date,
    horizon: Date,
  ): Promise<ReminderCandidate[]> {
    return this.prisma.appointment.findMany({
      where: {
        status: AppointmentStatus.SCHEDULED,
        startAt: { gte: now, lte: horizon },
        tenant: {
          isActive: true,
          subscription: {
            status: SubscriptionStatus.ACTIVE,
            plan: {
              code: { in: [PlanCode.BASIC, PlanCode.PRO] },
            },
          },
        },
      },
      select: {
        id: true,
        tenantId: true,
        startAt: true,
        endAt: true,
        customer: { select: { id: true, fullName: true, phone: true } },
        service: { select: { id: true, name: true } },
        resource: { select: { id: true, name: true } },
      },
      orderBy: { startAt: 'asc' },
      take: 200,
    });
  }

  async claimAppointmentReminder(
    appointmentId: string,
    tenantId: string,
  ): Promise<boolean> {
    const result = await this.prisma.appointment.updateMany({
      where: {
        id: appointmentId,
        tenantId,
        status: AppointmentStatus.SCHEDULED,
      },
      data: {
        status: AppointmentStatus.CONFIRMATION_SENT,
      },
    });
    return result.count > 0;
  }

  async findOverdueAppointments(
    cutoffEndAt: Date,
  ): Promise<OverdueAppointmentCandidate[]> {
    return this.prisma.appointment.findMany({
      where: {
        status: {
          in: [
            AppointmentStatus.SCHEDULED,
            AppointmentStatus.CONFIRMATION_SENT,
            AppointmentStatus.CONFIRMED,
          ],
        },
        endAt: { lte: cutoffEndAt },
        tenant: { isActive: true },
      },
      select: {
        id: true,
        tenantId: true,
        status: true,
        startAt: true,
        endAt: true,
      },
      orderBy: { endAt: 'asc' },
      take: 200,
    });
  }

  async markAppointmentNoShow(
    appointmentId: string,
    tenantId: string,
  ): Promise<boolean> {
    const result = await this.prisma.appointment.updateMany({
      where: {
        id: appointmentId,
        tenantId,
        status: {
          in: [
            AppointmentStatus.SCHEDULED,
            AppointmentStatus.CONFIRMATION_SENT,
          ],
        },
      },
      data: {
        status: AppointmentStatus.NO_SHOW,
      },
    });
    return result.count > 0;
  }

  async findExpiringGoogleWatchConnections(
    threshold: Date,
  ): Promise<ExpiringWatchConnection[]> {
    return this.prisma.googleCalendarConnection.findMany({
      where: {
        watchExpiresAt: { not: null, lte: threshold },
        tenant: { isActive: true },
      },
      select: {
        id: true,
        tenantId: true,
        resourceId: true,
        calendarId: true,
        watchChannelId: true,
        watchResourceId: true,
        watchExpiresAt: true,
      },
      orderBy: { watchExpiresAt: 'asc' },
      take: 100,
    });
  }
}
