export interface EarningsScheduleRow {
  date: string;
  time?: string | null;
  releaseAt?: string | null;
  reportTime?: string | null;
  estimatedReportTime?: string | null;
  timeZone?: string | null;
  timezone?: string | null;
  eventId?: string | null;
  confirmed?: boolean | null;
  isConfirmed?: boolean | null;
  reportPeriod?: string | null;
  fiscalPeriod?: string | null;
  currency?: string | null;
  reportedCurrency?: string | null;
}
interface Schedule {
  eventId: string | null;
  raw: string | null;
  zone: string | null;
  instant: string | null;
  method:
    | 'WITH_OFFSET'
    | 'WALL_CLOCK'
    | 'NO_TIME'
    | 'NO_ZONE'
    | 'LABEL'
    | 'AMBIGUOUS'
    | 'NONEXISTENT'
    | 'INVALID'
    | 'CONFLICT';
  certainty: 'ESTIMATED' | 'CONFIRMED' | 'UNKNOWN' | 'CONFLICT';
  period: string | null;
  currency: string | null;
}
function unique(values: (string | null | undefined)[]): string[] {
  return [...new Set(values.flatMap((v) => (v?.trim() ? [v.trim()] : [])))];
}
function localClock(zone: string): ((ms: number) => string) | null {
  if (zone !== 'UTC' && !/^[A-Za-z_]+\/[A-Za-z0-9_+./-]+$/.test(zone)) return null;
  try {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      calendar: 'iso8601',
      numberingSystem: 'latn',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    return (ms: number): string => {
      const out = Object.fromEntries(fmt.formatToParts(ms).map((p) => [p.type, p.value]));
      return (
        out.year +
        '-' +
        out.month +
        '-' +
        out.day +
        'T' +
        out.hour +
        ':' +
        out.minute +
        ':' +
        out.second
      );
    };
  } catch {
    return null;
  }
}
/** Interpret a source civil time only if exactly one instant agrees. Never choose a DST fold for a release. */
export function earningsTiming(row: EarningsScheduleRow): Schedule {
  const zones = unique([row.timeZone, row.timezone]);
  const clocks = unique([row.releaseAt, row.reportTime, row.estimatedReportTime, row.time]);
  const periods = unique([row.reportPeriod, row.fiscalPeriod]);
  const currencies = unique([row.currency, row.reportedCurrency]);
  const confirmed = [
    ...new Set([row.confirmed, row.isConfirmed].filter((v) => typeof v === 'boolean')),
  ];
  const raw = clocks[0] ?? null;
  const zone = zones[0] ?? null;
  const certainty: Schedule['certainty'] =
    confirmed.length > 1 || (confirmed[0] === true && row.estimatedReportTime)
      ? 'CONFLICT'
      : confirmed[0] === true
        ? 'CONFIRMED'
        : confirmed[0] === false || row.estimatedReportTime
          ? 'ESTIMATED'
          : 'UNKNOWN';
  const result = (method: Schedule['method'], ms?: number): Schedule => ({
    eventId: row.eventId ?? null,
    raw,
    zone,
    instant: ms == null ? null : new Date(ms).toISOString(),
    method,
    certainty,
    period: periods.length === 1 ? periods[0]! : null,
    currency: currencies.length === 1 ? currencies[0]! : null,
  });
  if (
    zones.length > 1 ||
    clocks.length > 1 ||
    periods.length > 1 ||
    currencies.length > 1 ||
    certainty === 'CONFLICT'
  )
    return result('CONFLICT');
  if (!raw) return result('NO_TIME');
  const m =
    /^(?:(\d{4}-\d\d-\d\d)[T ])?((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d)(\.\d{1,3})?)?(Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))?$/.exec(
      raw,
    );
  if (!m) return result(/[0-9]:|T\d/.test(raw) ? 'INVALID' : 'LABEL');
  if (m[1] && m[1] !== row.date) return result('CONFLICT');
  if (m[5] === '-00:00') return result('NO_ZONE');
  const wall = row.date + 'T' + m[2] + ':' + (m[3] ?? '00');
  const local = zone ? localClock(zone) : null;
  if (zone && !local) return result('INVALID');
  if (m[5]) {
    const ms = Date.parse(wall + (m[4] ?? '') + m[5]);
    if (!Number.isFinite(ms)) return result('INVALID');
    if (local && local(ms) !== wall) return result('CONFLICT');
    return result('WITH_OFFSET', ms);
  }
  if (!local) return result('NO_ZONE');
  const nominal = Date.parse(wall + 'Z');
  const offsets = new Set<number>();
  for (let h = -36; h <= 36; h += 6) {
    const probe = nominal + h * 3600000;
    offsets.add(Date.parse(local(probe) + 'Z') - probe);
  }
  const matches = Array.from(offsets)
    .map((offset) => nominal - offset)
    .filter((ms) => Number.isFinite(ms) && local(ms) === wall);
  if (matches.length !== 1) return result(matches.length ? 'AMBIGUOUS' : 'NONEXISTENT');
  return result('WALL_CLOCK', matches[0]! + Math.round(Number(m[4] ?? 0) * 1000));
}
