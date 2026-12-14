import { chartNumber } from '../../../shared/chart-data.ts';
import type { ChartRow } from '../../../shared/chart-data.ts';

/** Revisions remain visible in the original records; never pick a winner by array order. */
export function financialChartRows(rows: Record<string, unknown>[], keys: string[]): ChartRow[] {
  const periods = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    if (typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue;
    const date = new Date(`${row.date}T00:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== row.date) continue;
    periods.set(row.date, [...(periods.get(row.date) ?? []), row]);
  }
  return [...periods]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([x, records]) => ({
      x,
      values: Object.fromEntries(
        keys.map((key) => [key, records.length === 1 ? chartNumber(records[0]?.[key]) : null]),
      ),
      annotations: {
        disclosure: records
          .map((row) => (typeof row.acceptedDate === 'string' ? row.acceptedDate : '披露时间未知'))
          .join(' / '),
        status:
          records.length === 1
            ? '单条来源记录；未独立核验'
            : `重复期末记录（${records.length}条）；指标未选定，核对全部原始记录`,
      },
    }));
}
