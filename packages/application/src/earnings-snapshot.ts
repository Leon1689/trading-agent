import { parseWireJson } from '../../contracts/src/wire-json.ts';
import {
  EarningsSnapshotSchema,
  type EarningsCalendarQuery,
  type EarningsCalendarReport,
} from '../../contracts/src/earnings-calendar.ts';
import { earningsCalendarReport } from './earnings-calendar.ts';
import { TradingTaskError } from './tasks/common.ts';
/** The loaded file can describe its own closed range only. It never upgrades a remote page. */
export function declaredEarningsCalendar(
  query: EarningsCalendarQuery,
  file: { id: string; content: string; mimeType: string },
  now: number,
): EarningsCalendarReport {
  try {
    if (file.mimeType !== 'application/json') throw Error();
    const raw = parseWireJson(file.content, (key, value, context) =>
      typeof value === 'number' &&
      ['epsActual', 'epsEstimated', 'revenueActual', 'revenueEstimated'].includes(key) &&
      context?.source
        ? context.source
        : value,
    );
    const { rows, source, sourceUrl, asOf, coverage } = EarningsSnapshotSchema.parse(raw);
    if (
      Date.parse(asOf) > now ||
      rows.some(
        (r) =>
          r.lastUpdated &&
          (r.lastUpdated.length === 10
            ? r.lastUpdated > asOf.slice(0, 10)
            : Date.parse(r.lastUpdated) > Date.parse(asOf)),
      )
    )
      throw Error();
    return earningsCalendarReport(
      query,
      {
        data: rows,
        source,
        asOf,
        receivedAt: new Date(now).toISOString(),
        complete: true,
        mode: 'FILE_DECLARED',
        missing: [],
      },
      {
        fileId: file.id,
        source,
        sourceUrl,
        asOf,
        coverage,
        index: rows.map(({ symbol, date }) => ({ symbol, date })),
      },
    );
  } catch {
    throw new TradingTaskError(
      'INVALID_CALENDAR_FILE',
      '日历文件的来源、时点、记录数或声明范围与查询不符。',
    );
  }
}
