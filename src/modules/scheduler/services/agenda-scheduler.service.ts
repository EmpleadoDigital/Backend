import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AppointmentStatus } from '@prisma/client';
import { REALTIME_EVENTS } from '../../../core/realtime/realtime-events.type.js';
import { RealtimeService } from '../../../core/realtime/realtime.service.js';
import {
  type ExpiringWatchConnection,
  type ReminderCandidate,
  SchedulerRepository,
} from '../repositories/scheduler.repository.js';

export type ReminderDispatcher = (candidate: ReminderCandidate) => Promise<void>;
export type GoogleWatchRenewer = (
  connection: ExpiringWatchConnection,
) => Promise<void>;

const REMINDER_HORIZON_MS = 24 * 60 * 60 * 1000;
const OVERDUE_GRACE_MS = 30 * 60 * 1000;
const WATCH_RENEWAL_HORIZON_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AgendaSchedulerService {
  private readonly logger = new Logger(AgendaSchedulerService.name);
  private reminderDispatcher: ReminderDispatcher | null = null;
  private googleWatchRenewer: GoogleWatchRenewer | null = null;
  private runningReminders = false;
  private runningOverdue = false;
  private runningWatchRenewal = false;

  constructor(
    private readonly schedulerRepository: SchedulerRepository,
    private readonly realtimeService: RealtimeService,
  ) {}

  registerReminderDispatcher(dispatcher: ReminderDispatcher): void {
    this.reminderDispatcher = dispatcher;
  }

  registerGoogleWatchRenewer(renewer: GoogleWatchRenewer): void {
    this.googleWatchRenewer = renewer;
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async handleReminderCron(): Promise<void> {
    if (this.runningReminders) {
      return;
    }
    this.runningReminders = true;
    try {
      await this.processUpcomingReminders();
    } catch (error: unknown) {
      this.logger.error(
        `Error en cron de recordatorios 24h: ${this.errorMessage(error)}`,
      );
    } finally {
      this.runningReminders = false;
    }
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async handleOverdueCron(): Promise<void> {
    if (this.runningOverdue) {
      return;
    }
    this.runningOverdue = true;
    try {
      await this.processOverdueAppointments();
    } catch (error: unknown) {
      this.logger.error(
        `Error en cron de citas vencidas: ${this.errorMessage(error)}`,
      );
    } finally {
      this.runningOverdue = false;
    }
  }

  @Cron(CronExpression.EVERY_HOUR)
  async handleGoogleWatchRenewalCron(): Promise<void> {
    if (this.runningWatchRenewal) {
      return;
    }
    this.runningWatchRenewal = true;
    try {
      await this.renewExpiringGoogleWatches();
    } catch (error: unknown) {
      this.logger.error(
        `Error en cron de renovacion Google Watch: ${this.errorMessage(error)}`,
      );
    } finally {
      this.runningWatchRenewal = false;
    }
  }

  async processUpcomingReminders(now = new Date()): Promise<{
    scanned: number;
    processed: number;
    errors: number;
  }> {
    const horizon = new Date(now.getTime() + REMINDER_HORIZON_MS);
    const candidates =
      await this.schedulerRepository.findUpcomingReminderCandidates(
        now,
        horizon,
      );

    let processed = 0;
    let errors = 0;

    for (const candidate of candidates) {
      const claimed = await this.schedulerRepository.claimAppointmentReminder(
        candidate.id,
        candidate.tenantId,
      );
      if (!claimed) {
        continue;
      }

      if (this.reminderDispatcher) {
        try {
          await this.reminderDispatcher(candidate);
        } catch (error: unknown) {
          errors += 1;
          this.logger.warn(
            `Error despachando recordatorio para cita ${candidate.id}: ${this.errorMessage(error)}`,
          );
        }
      }

      this.realtimeService.emitToTenant(
        candidate.tenantId,
        REALTIME_EVENTS.APPOINTMENT_UPDATED,
        {
          appointment: {
            id: candidate.id,
            status: AppointmentStatus.CONFIRMATION_SENT,
          },
          reminder24h: true,
        },
      );
      processed += 1;
    }

    return { scanned: candidates.length, processed, errors };
  }

  async processOverdueAppointments(now = new Date()): Promise<{
    scanned: number;
    markedNoShow: number;
    alerted: number;
  }> {
    const cutoff = new Date(now.getTime() - OVERDUE_GRACE_MS);
    const candidates =
      await this.schedulerRepository.findOverdueAppointments(cutoff);

    let markedNoShow = 0;
    let alerted = 0;

    for (const candidate of candidates) {
      if (
        candidate.status === AppointmentStatus.SCHEDULED ||
        candidate.status === AppointmentStatus.CONFIRMATION_SENT
      ) {
        const updated = await this.schedulerRepository.markAppointmentNoShow(
          candidate.id,
          candidate.tenantId,
        );
        if (updated) {
          markedNoShow += 1;
          this.realtimeService.emitToTenant(
            candidate.tenantId,
            REALTIME_EVENTS.APPOINTMENT_UPDATED,
            {
              appointment: {
                id: candidate.id,
                status: AppointmentStatus.NO_SHOW,
              },
              alert: 'OVERDUE_NO_SHOW',
            },
          );
        }
      } else {
        alerted += 1;
        this.realtimeService.emitToTenant(
          candidate.tenantId,
          REALTIME_EVENTS.APPOINTMENT_UPDATED,
          {
            appointment: {
              id: candidate.id,
              status: candidate.status,
            },
            alert: 'OVERDUE_UNCOMPLETED',
          },
        );
      }
    }

    return { scanned: candidates.length, markedNoShow, alerted };
  }

  async renewExpiringGoogleWatches(now = new Date()): Promise<{
    scanned: number;
    renewed: number;
    errors: number;
  }> {
    const threshold = new Date(now.getTime() + WATCH_RENEWAL_HORIZON_MS);
    const expiring =
      await this.schedulerRepository.findExpiringGoogleWatchConnections(
        threshold,
      );

    if (!this.googleWatchRenewer) {
      return { scanned: expiring.length, renewed: 0, errors: 0 };
    }

    let renewed = 0;
    let errors = 0;

    for (const connection of expiring) {
      try {
        await this.googleWatchRenewer(connection);
        renewed += 1;
      } catch (error: unknown) {
        errors += 1;
        this.logger.warn(
          `No se pudo renovar Google Watch ${connection.id}: ${this.errorMessage(error)}`,
        );
      }
    }

    return { scanned: expiring.length, renewed, errors };
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Error desconocido';
  }
}
