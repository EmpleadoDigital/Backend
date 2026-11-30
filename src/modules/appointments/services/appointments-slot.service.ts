import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthenticatedUser } from '../../auth/entities/authenticated-user.entity.js';
import type {
  FreeSlotItemDto,
  FreeSlotsQueryDto,
  FreeSlotsResponseDto,
} from '../dto/appointments.dto.js';
import { AppointmentsRepository } from '../repositories/appointments.repository.js';
import {
  DEFAULT_BUSINESS_TIMEZONE,
  getDayKeyForDateString,
  minutesToTimeString,
  parseDayWorkingRanges,
  timeStringToMinutes,
  zonedDateTimeToUtc,
} from '../utils/working-hours.util.js';
import { CalendarBridgeService } from './calendar-bridge.service.js';

interface TimeInterval {
  startMs: number;
  endMs: number;
}

@Injectable()
export class AppointmentsSlotService {
  constructor(
    private readonly appointmentsRepository: AppointmentsRepository,
    private readonly calendarBridgeService: CalendarBridgeService,
  ) {}

  async findFreeSlots(
    tenantId: string,
    query: FreeSlotsQueryDto,
    user?: AuthenticatedUser,
  ): Promise<FreeSlotsResponseDto> {
    const timezone = query.timezone?.trim() || DEFAULT_BUSINESS_TIMEZONE;
    this.validateTimezone(timezone);

    const service = await this.appointmentsRepository.findServiceById(
      tenantId,
      query.serviceId,
    );
    if (!service || !service.isActive) {
      throw new NotFoundException('Servicio activo no encontrado');
    }

    if (user?.role === UserRole.STAFF && query.resourceId) {
      const targetResource = await this.appointmentsRepository.findResourceById(
        tenantId,
        query.resourceId,
      );
      if (!targetResource || targetResource.userId !== user.userId) {
        throw new ForbiddenException(
          'Solo puedes consultar disponibilidad de tu recurso asignado',
        );
      }
    }

    const resources = await this.appointmentsRepository.findActiveResources(
      tenantId,
      {
        resourceId: query.resourceId,
        userId: user?.role === UserRole.STAFF ? user.userId : undefined,
      },
    );

    if (query.resourceId && resources.length === 0) {
      throw new NotFoundException('Recurso activo no encontrado');
    }

    const dayKey = getDayKeyForDateString(query.date, timezone);
    const dayStartUtc = zonedDateTimeToUtc(query.date, 0, timezone);
    const dayEndUtc = zonedDateTimeToUtc(query.date, 1440, timezone);

    const resourceIds = resources.map((r) => r.id);
    const appointments =
      await this.appointmentsRepository.findActiveAppointmentsForResourcesInWindow(
        tenantId,
        resourceIds,
        dayStartUtc,
        dayEndUtc,
      );

    const externalByResource = await Promise.all(
      resources.map(async (resource) => ({
        resourceId: resource.id,
        intervals: await this.calendarBridgeService.getExternalBusyIntervals(
          tenantId,
          resource.id,
          dayStartUtc,
          dayEndUtc,
        ),
      })),
    );

    const slotDurationMin = service.durationMin + (service.bufferMin ?? 0);
    const stepMin = query.stepMin ?? slotDurationMin;
    const slotDurationMs = slotDurationMin * 60_000;
    const stepMs = stepMin * 60_000;

    const slots: FreeSlotItemDto[] = [];

    for (const resource of resources) {
      const workingRanges = parseDayWorkingRanges(
        resource.workingHoursJson,
        dayKey,
      );
      if (workingRanges.length === 0) {
        continue;
      }

      const dbBusy: TimeInterval[] = appointments
        .filter((a) => a.resourceId === resource.id)
        .map((a) => ({
          startMs: a.startAt.getTime(),
          endMs: a.endAt.getTime(),
        }));

      const extBusy: TimeInterval[] = (
        externalByResource.find((e) => e.resourceId === resource.id)
          ?.intervals ?? []
      ).map((b) => ({
        startMs: b.startAt.getTime(),
        endMs: b.endAt.getTime(),
      }));

      const mergedBusy = this.mergeIntervals([...dbBusy, ...extBusy]);

      for (const range of workingRanges) {
        const rangeStartMin = timeStringToMinutes(range.start);
        const rangeEndMin = timeStringToMinutes(range.end);
        if (rangeEndMin <= rangeStartMin) {
          continue;
        }

        const rangeStartMs = zonedDateTimeToUtc(
          query.date,
          rangeStartMin,
          timezone,
        ).getTime();
        const rangeEndMs = zonedDateTimeToUtc(
          query.date,
          rangeEndMin,
          timezone,
        ).getTime();

        const freeWindows = this.subtractBusyIntervals(
          { startMs: rangeStartMs, endMs: rangeEndMs },
          mergedBusy,
        );

        for (const window of freeWindows) {
          let cursorMs = window.startMs;
          while (cursorMs + slotDurationMs <= window.endMs) {
            const slotStart = new Date(cursorMs);
            const slotEnd = new Date(cursorMs + slotDurationMs);
            const startOffsetMin = Math.round(
              (cursorMs - dayStartUtc.getTime()) / 60_000,
            );
            const endOffsetMin = startOffsetMin + slotDurationMin;

            slots.push({
              resourceId: resource.id,
              resourceName: resource.name,
              startAt: slotStart,
              endAt: slotEnd,
              startTimeLocal: minutesToTimeString(startOffsetMin),
              endTimeLocal: minutesToTimeString(endOffsetMin),
            });

            cursorMs += stepMs;
          }
        }
      }
    }

    slots.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());

    return {
      date: query.date,
      timezone,
      serviceId: service.id,
      durationMin: service.durationMin,
      bufferMin: service.bufferMin ?? 0,
      resourcesCount: resources.length,
      slots,
    };
  }

  private mergeIntervals(intervals: TimeInterval[]): TimeInterval[] {
    if (intervals.length === 0) {
      return [];
    }
    const sorted = [...intervals]
      .filter((i) => i.endMs > i.startMs)
      .sort((a, b) => a.startMs - b.startMs);

    if (sorted.length === 0) {
      return [];
    }

    const merged: TimeInterval[] = [{ ...sorted[0] }];
    for (let idx = 1; idx < sorted.length; idx += 1) {
      const current = sorted[idx];
      const last = merged[merged.length - 1];
      if (current.startMs <= last.endMs) {
        last.endMs = Math.max(last.endMs, current.endMs);
      } else {
        merged.push({ ...current });
      }
    }
    return merged;
  }

  private subtractBusyIntervals(
    workingWindow: TimeInterval,
    busyIntervals: TimeInterval[],
  ): TimeInterval[] {
    let available: TimeInterval[] = [workingWindow];

    for (const busy of busyIntervals) {
      const next: TimeInterval[] = [];
      for (const piece of available) {
        if (busy.endMs <= piece.startMs || busy.startMs >= piece.endMs) {
          next.push(piece);
          continue;
        }
        if (busy.startMs > piece.startMs) {
          next.push({ startMs: piece.startMs, endMs: busy.startMs });
        }
        if (busy.endMs < piece.endMs) {
          next.push({ startMs: busy.endMs, endMs: piece.endMs });
        }
      }
      available = next;
      if (available.length === 0) {
        break;
      }
    }

    return available;
  }

  private validateTimezone(timeZone: string): void {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone });
    } catch {
      throw new BadRequestException(`Zona horaria invalida: ${timeZone}`);
    }
  }
}
