import { earningsTiming, type EarningsScheduleRow } from './earnings-timing.ts';
export interface EarningsCalendarRow extends EarningsScheduleRow {
  symbol: string;
  date: string;
  time?: string | null;
  lastUpdated?: string | null;
  epsActual?: string | number | null;
  epsEstimated?: string | number | null;
  revenueActual?: string | number | null;
  revenueEstimated?: string | number | null;
}
export interface EarningsCalendarItem {
  sourceIndex: number;
  timing: ReturnType<typeof earningsTiming>;
  symbol: string;
  date: string;
  time: string | null;
  lastUpdated: string | null;
  sameDateRows: number;
  epsActual: string | null;
  epsEstimated: string | null;
  revenueActual: string | null;
  revenueEstimated: string | null;
}
function decimalText(value: string | number | null | undefined): string | null {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  const encoded = String(Math.abs(value));
  if (!encoded.includes('e')) return String(value);
  const [mantissa, exponent] = encoded.split('e');
  const [whole, fraction = ''] = mantissa!.split('.');
  const digits = whole! + fraction;
  const point = whole!.length + Number(exponent);
  const unsigned =
    point <= 0
      ? '0.' + '0'.repeat(-point) + digits
      : digits.slice(0, point) +
        (point < digits.length ? '.' + digits.slice(point) : '0'.repeat(point - digits.length));
  return (value < 0 ? '-' : '') + unsigned;
}
/** Source date has no verified timezone. Never convert it through a midnight timestamp. */
export function selectEarningsCalendar(
  rows: readonly EarningsCalendarRow[],
  query: { from: string; to: string; symbols: readonly string[] },
): EarningsCalendarItem[] {
  const selected = new Set(query.symbols);
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = JSON.stringify([row.symbol, row.date]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return rows
    .map((row, sourceIndex) => ({
      sourceIndex,
      symbol: row.symbol,
      date: row.date,
      time: row.time ?? null,
      timing: earningsTiming(row),
      lastUpdated: row.lastUpdated ?? null,
      sameDateRows: counts.get(JSON.stringify([row.symbol, row.date]))!,
      epsActual: decimalText(row.epsActual),
      epsEstimated: decimalText(row.epsEstimated),
      revenueActual: decimalText(row.revenueActual),
      revenueEstimated: decimalText(row.revenueEstimated),
    }))
    .filter(
      (row) =>
        row.date >= query.from &&
        row.date <= query.to &&
        (!selected.size || selected.has(row.symbol)),
    )
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.symbol.localeCompare(b.symbol) ||
        a.sourceIndex - b.sourceIndex,
    );
}
