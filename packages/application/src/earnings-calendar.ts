import { earningsOffset, type EarningsDeclaration } from '../../contracts/src/earnings-source.ts';
import {
  EarningsCalendarReportSchema,
  EarningsSourceRowsSchema,
} from '../../contracts/src/earnings-calendar.ts';
import type {
  EarningsCalendarQuery,
  EarningsCalendarReport,
} from '../../contracts/src/earnings-calendar.ts';
import type { TaskProviderResult } from '../../domain/src/trading-task-ports.ts';
import { selectEarningsCalendar } from '../../domain/src/earnings-calendar.ts';
export function earningsCalendarReport(
  query: EarningsCalendarQuery,
  value: TaskProviderResult | null,
  declaration?: EarningsDeclaration,
): EarningsCalendarReport {
  const rows = value ? EarningsSourceRowsSchema.parse(value.data) : [];
  const items = selectEarningsCalendar(rows, query);
  return EarningsCalendarReportSchema.parse({
    version: 1,
    requested: query,
    status: !value
      ? 'UNAVAILABLE'
      : declaration && !items.length
        ? 'NO_EVENTS_IN_DECLARED_RANGE'
        : !rows.length
          ? 'EMPTY_SOURCE_RESPONSE'
          : !items.length
            ? 'NO_MATCH_IN_RETURNED'
            : 'ROWS',
    source: value?.source ?? null,
    receivedAt: value?.receivedAt ?? null,
    sourceAsOf: value?.asOf ?? null,
    sourceRows: rows.length,
    matchedRows: items.length,
    truncated: value?.complete === false,
    coverage: declaration ? 'FILE_DECLARED_RANGE' : 'SOURCE_PAGE_ONLY_UNVERIFIED_TOTAL',
    ...(declaration
      ? { declaration }
      : value
        ? { window: { offset: earningsOffset(query.after), next: value.nextCursor ?? null } }
        : {}),
    dateBasis: 'SOURCE_DATE_TIMEZONE_UNVERIFIED',
    items,
    issues: [
      declaration
        ? 'File declaration only. It has not been independently checked against the issuer.'
        : 'Source page does not prove a complete calendar or absence of events.',
      'Only unambiguous release times are converted. Announcement dates retain the source calendar.',
      'Source amounts and per-share basis have not been independently verified.',
      ...(items.some((row) => row.sameDateRows > 1)
        ? ['Multiple source rows share symbol/date; no revision was automatically selected.']
        : []),
      ...(!value ? ['Source unavailable.'] : (value.missing ?? [])),
    ],
  });
}
