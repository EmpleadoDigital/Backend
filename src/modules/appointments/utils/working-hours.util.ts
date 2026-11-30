import type { WeeklyWorkingHours } from '../../onboarding/entities/business-template.entity.js';

export interface WorkingHourRange {
  start: string;
  end: string;
}

export const DEFAULT_BUSINESS_TIMEZONE = 'America/Mexico_City';

const WEEKDAY_MAP: Record<string, keyof WeeklyWorkingHours> = {
  mon: 'monday',
  tue: 'tuesday',
  wed: 'wednesday',
  thu: 'thursday',
  fri: 'friday',
  sat: 'saturday',
  sun: 'sunday',
};

export interface ZonedDateParts {
  dateKey: string;
  dayKey: keyof WeeklyWorkingHours;
  minutesOfDay: number;
}

export function timeStringToMinutes(time: string): number {
  const [hoursStr, minutesStr] = time.split(':');
  const hours = Number(hoursStr);
  const minutes = Number(minutesStr);
  return hours * 60 + minutes;
}

export function minutesToTimeString(minutes: number): string {
  const hrs = Math.floor(minutes / 60)
    .toString()
    .padStart(2, '0');
  const mins = (minutes % 60).toString().padStart(2, '0');
  return `${hrs}:${mins}`;
}

export function getZonedDateParts(
  date: Date,
  timeZone = DEFAULT_BUSINESS_TIMEZONE,
): ZonedDateParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const getPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '';

  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const weekday = getPart('weekday').toLowerCase().slice(0, 3);
  const hourRaw = Number(getPart('hour'));
  const hour = hourRaw === 24 ? 0 : hourRaw;
  const minute = Number(getPart('minute'));

  return {
    dateKey: `${year}-${month}-${day}`,
    dayKey: WEEKDAY_MAP[weekday] ?? 'monday',
    minutesOfDay: hour * 60 + minute,
  };
}

export function getDayKeyForDateString(
  dateStr: string,
  timeZone = DEFAULT_BUSINESS_TIMEZONE,
): keyof WeeklyWorkingHours {
  const midday = new Date(`${dateStr}T12:00:00Z`);
  return getZonedDateParts(midday, timeZone).dayKey;
}

export function zonedDateTimeToUtc(
  dateStr: string,
  minutesOfDay: number,
  timeZone = DEFAULT_BUSINESS_TIMEZONE,
): Date {
  const hours = Math.floor(minutesOfDay / 60);
  const mins = minutesOfDay % 60;
  const baseUtc = Date.UTC(
    Number(dateStr.slice(0, 4)),
    Number(dateStr.slice(5, 7)) - 1,
    Number(dateStr.slice(8, 10)),
    hours,
    mins,
    0,
    0,
  );

  // Iterativamente converge hacia el instante UTC cuya hora local en timeZone coincide
  let candidate = new Date(baseUtc);
  for (let i = 0; i < 2; i += 1) {
    const zoned = getZonedDateParts(candidate, timeZone);
    const desiredDayMs = Date.UTC(
      Number(dateStr.slice(0, 4)),
      Number(dateStr.slice(5, 7)) - 1,
      Number(dateStr.slice(8, 10)),
    );
    const zonedDayMs = Date.UTC(
      Number(zoned.dateKey.slice(0, 4)),
      Number(zoned.dateKey.slice(5, 7)) - 1,
      Number(zoned.dateKey.slice(8, 10)),
    );
    const diffMinutes =
      Math.round((desiredDayMs - zonedDayMs) / 60_000) +
      (minutesOfDay - zoned.minutesOfDay);
    if (diffMinutes === 0) {
      break;
    }
    candidate = new Date(candidate.getTime() + diffMinutes * 60_000);
  }
  return candidate;
}

export function parseDayWorkingRanges(
  workingHoursJson: unknown,
  dayKey: keyof WeeklyWorkingHours,
): WorkingHourRange[] {
  if (!workingHoursJson || typeof workingHoursJson !== 'object') {
    return [];
  }
  const dayRanges = (workingHoursJson as Record<string, unknown>)[dayKey];
  if (!Array.isArray(dayRanges)) {
    return [];
  }
  return dayRanges.filter(
    (item): item is WorkingHourRange =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as WorkingHourRange).start === 'string' &&
      typeof (item as WorkingHourRange).end === 'string',
  );
}

export function isIntervalWithinWorkingHours(
  workingHoursJson: unknown,
  startAt: Date,
  endAt: Date,
  timeZone = DEFAULT_BUSINESS_TIMEZONE,
): boolean {
  if (endAt <= startAt) {
    return false;
  }

  const startParts = getZonedDateParts(startAt, timeZone);
  // Restamos 1ms para que las citas que terminan exactamente a medianoche 00:00 permanezcan en el mismo dia
  const endCheckDate = new Date(endAt.getTime() - 1);
  const endParts = getZonedDateParts(endCheckDate, timeZone);

  if (startParts.dateKey !== endParts.dateKey) {
    return false;
  }

  const startMin = startParts.minutesOfDay;
  const endMin = endParts.minutesOfDay + 1;
  const ranges = parseDayWorkingRanges(workingHoursJson, startParts.dayKey);

  return ranges.some((range) => {
    const rangeStart = timeStringToMinutes(range.start);
    const rangeEnd = timeStringToMinutes(range.end);
    return startMin >= rangeStart && endMin <= rangeEnd;
  });
}
