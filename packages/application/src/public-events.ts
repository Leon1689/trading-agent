import {
  matchesEventFilter,
  EventReadSchema,
  PublicEventsReportSchema,
  matchesEvent,
  sourceQuery,
} from '../../contracts/src/public-events.ts';
import type { PublicEventsReport } from '../../contracts/src/public-events.ts';
import type { TradingTaskInput } from '../../contracts/src/trading-tasks.ts';
import type { TradingTaskDependencies } from '../../domain/src/trading-task-ports.ts';
import { TradingTaskError, requireScope, observe, missing } from './tasks/common.ts';
import type { TaskState } from './tasks/common.ts';

export async function researchPublicEvents(
  input: TradingTaskInput<'research_market'>,
  dependencies: Pick<TradingTaskDependencies, 'market'>,
  state: TaskState,
): Promise<PublicEventsReport> {
  requireScope(state, 'market');
  const query = input.publicEvents;
  if (
    !query ||
    input.filingResearch ||
    input.calendarFile ||
    input.calendar ||
    input.fileIds.length ||
    input.securityReview ||
    input.symbols.length ||
    input.period ||
    input.financialStatements ||
    input.analysts ||
    input.history ||
    input.overview ||
    input.calculation ||
    input.inspectEventFiles ||
    input.screen ||
    input.options ||
    input.optionScreening ||
    input.saveReport
  )
    throw new TradingTaskError('EVENTS_ONLY', '公开事件查询不能混用其他任务参数。');
  const results: PublicEventsReport['results'] = [];
  for (const category of query.categories) {
    const q = sourceQuery(query, category);
    if (!q) throw new TradingTaskError('INVALID_EVENT_SOURCE', '公司事件需要同时指定标的和 CIK。');
    const field = 'publicEvents.' + category;
    const raw = await observe(state, field, () =>
      'cik' in q
        ? dependencies.market?.disclosures?.(q, state.context)
        : dependencies.market?.policy?.(q, state.context),
    );
    const checked = EventReadSchema.safeParse(raw);
    if (
      !checked.success ||
      checked.data.data.excluded !== undefined ||
      !matchesEvent(checked.data, q)
    ) {
      const issue = !raw ? 'UNAVAILABLE' : raw.mode !== 'live' ? 'UNVERIFIED' : 'INVALID_SOURCE';
      missing(state, field, issue);
      results.push({ category, read: null, issue });
      continue;
    }
    const read = checked.data;
    if (query.filter) {
      const page = read.data;
      const found = page.rows.filter((v) => matchesEventFilter(v, query.filter));
      page.excluded = page.rows.length - found.length;
      page.rows = found;
    }
    state.sources.push({ label: field, source: read.source, asOf: null });
    if (read.data.skipped) missing(state, field, 'INCOMPLETE_EVENT_INDEX');
    if (!read.data.rows.length) missing(state, field, 'NO_MATCHING_EVENTS');
    results.push({ category, read, issue: null });
  }
  return PublicEventsReportSchema.parse({ query, results });
}
