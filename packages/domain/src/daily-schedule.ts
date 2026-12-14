/** Calendar scheduling is independent of wall-clock access and broker execution. */
export interface DailySchedule {
  kind: 'DAILY';
  timeZone: string;
  localTime: string;
}
export type AllocationCalendar =
  | DailySchedule
  | { kind: 'WEEKLY'; weekday: number; timeZone: string; localTime: string }
  | { kind: 'MONTHLY'; monthDay: number; timeZone: string; localTime: string };
interface LocalMinute {
  date: string;
  time: string;
}
function formatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}
function localMinute(format: Intl.DateTimeFormat, instant: number): LocalMinute {
  const parts = format.formatToParts(instant);
  const value = (key: string): string => parts.find((part) => part.type === key)?.value ?? '';
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    time: `${value('hour')}:${value('minute')}`,
  };
}
/** All minute occurrences in the bounded IANA offset window; always choose the first fold. */
function firstOccurrence(date: string, time: string, format: Intl.DateTimeFormat): number | null {
  const nominal = Date.parse(`${date}T${time}:00.000Z`);
  for (
    let instant = nominal - 24 * 3_600_000;
    instant <= nominal + 24 * 3_600_000;
    instant += 60_000
  ) {
    const local = localMinute(format, instant);
    if (local.date === date && local.time === time) return instant;
  }
  return null;
}
function occurrence(schedule: AllocationCalendar, anchor: number, direction: 1 | -1): number {
  if (!Number.isFinite(anchor)) throw new Error('Invalid schedule clock.');
  const format = formatter(schedule.timeZone);
  const date = localMinute(format, anchor).date;
  const midnight = Date.parse(`${date}T00:00:00.000Z`);
  // A nonexistent local minute/day is skipped, never silently moved to another time.
  // Invalid month days and local minutes in a DST gap are skipped, never shifted.
  const horizon = schedule.kind === 'MONTHLY' ? 125 : schedule.kind === 'WEEKLY' ? 22 : 8;
  for (let day = 0; day < horizon; day += 1) {
    const candidateDate = new Date(midnight + direction * day * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const candidate = new Date(candidateDate);
    if (schedule.kind === 'MONTHLY' && candidate.getUTCDate() !== schedule.monthDay) continue;
    if (schedule.kind === 'WEEKLY' && (candidate.getUTCDay() || 7) !== schedule.weekday) continue;
    const instant = firstOccurrence(candidateDate, schedule.localTime, format);
    if (instant !== null && (direction === 1 ? instant > anchor : instant <= anchor))
      return instant;
  }
  throw new Error('No calendar occurrence in the supported window.');
}
export function nextAllocationOccurrence(schedule: AllocationCalendar, after: number): number {
  return occurrence(schedule, after, 1);
}
export function latestAllocationOccurrence(schedule: AllocationCalendar, at: number): number {
  return occurrence(schedule, at, -1);
}
export function nextDailyOccurrence(schedule: DailySchedule, after: number): number {
  return occurrence(schedule, after, 1);
}
export function latestDailyOccurrence(schedule: DailySchedule, at: number): number {
  return occurrence(schedule, at, -1);
}
