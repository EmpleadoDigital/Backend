import { Injectable, Logger } from '@nestjs/common';

export type CalendarSyncAction = 'CREATE' | 'UPDATE' | 'DELETE';

export interface ExternalBusyInterval {
  startAt: Date;
  endAt: Date;
  source: 'google_calendar';
  summary?: string;
}

export type OutboundSyncHandler = (
  tenantId: string,
  appointmentId: string,
  action: CalendarSyncAction,
) => Promise<void>;

export type ExternalBusyProvider = (
  tenantId: string,
  resourceId: string | undefined,
  from: Date,
  to: Date,
) => Promise<ExternalBusyInterval[]>;

@Injectable()
export class CalendarBridgeService {
  private readonly logger = new Logger(CalendarBridgeService.name);
  private outboundSyncHandler: OutboundSyncHandler | null = null;
  private externalBusyProvider: ExternalBusyProvider | null = null;

  registerOutboundSyncHandler(handler: OutboundSyncHandler): void {
    this.outboundSyncHandler = handler;
  }

  registerExternalBusyProvider(provider: ExternalBusyProvider): void {
    this.externalBusyProvider = provider;
  }

  notifyAppointmentChanged(
    tenantId: string,
    appointmentId: string,
    action: CalendarSyncAction,
  ): void {
    if (!this.outboundSyncHandler) {
      return;
    }
    void this.outboundSyncHandler(tenantId, appointmentId, action).catch(
      (error: unknown) => {
        const message =
          error instanceof Error ? error.message : 'Error desconocido';
        this.logger.warn(
          `Fallo sincronizacion saliente de Google Calendar (${action}) para cita ${appointmentId}: ${message}`,
        );
      },
    );
  }

  async getExternalBusyIntervals(
    tenantId: string,
    resourceId: string | undefined,
    from: Date,
    to: Date,
  ): Promise<ExternalBusyInterval[]> {
    if (!this.externalBusyProvider) {
      return [];
    }
    try {
      return await this.externalBusyProvider(tenantId, resourceId, from, to);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Error desconocido';
      this.logger.warn(
        `No se pudieron consultar bloqueos externos de Google Calendar: ${message}`,
      );
      return [];
    }
  }
}
