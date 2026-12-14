import {
  BoardReadSchema,
  IndexReadSchema,
  TreasuryReadSchema,
  DailyReportSchema,
} from '../../contracts/src/daily-market.ts';
import type { DailyReport, RankedPage } from '../../contracts/src/daily-market.ts';
import type { TradingTaskInput } from '../../contracts/src/trading-tasks.ts';
import type { TradingTaskDependencies } from '../../domain/src/trading-task-ports.ts';
import { rankListed } from '../../domain/src/stock-rank.ts';
import { TradingTaskError, requireScope, observe, missing } from './tasks/common.ts';
import type { TaskState } from './tasks/common.ts';

export async function researchDaily(
  input: TradingTaskInput<'research_market'>,
  dependencies: Pick<TradingTaskDependencies, 'market'>,
  state: TaskState,
): Promise<DailyReport> {
  requireScope(state, 'market');
  const q = input.daily;
  if (
    !q ||
    input.publicEvents ||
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
    throw new TradingTaskError('DAILY_ONLY', '公开盘后查询不能混用其他任务参数。');
  const report: DailyReport = { query: q, stocks: null, index: null, rates: null };
  const record = (label: string, source: string, day: string, complete: boolean): void => {
    state.sources.push({ label, source, asOf: day });
    if (!complete) missing(state, label, 'DAILY_SOURCE_INCOMPLETE');
  };
  if (q.kind === 'RANK') {
    const raw = await observe(state, 'daily.stocks', () =>
      dependencies.market?.twseStocks?.(q.snapshot ? { snapshot: q.snapshot } : {}, state.context),
    );
    const p = BoardReadSchema.safeParse(raw);
    if (!p.success || (q.snapshot && q.snapshot !== p.data.data.snapshot)) {
      missing(state, 'daily.stocks', q.snapshot ? 'REFRESH_SNAPSHOT' : 'UNVERIFIED_DAILY_STOCKS');
    } else {
      const { rows, ...meta } = p.data.data;
      record('daily.stocks', p.data.source, meta.day, p.data.complete);
      record('daily.roster', p.data.source, meta.rosterDay, true);
      const page: RankedPage = { ...meta, receivedAt: p.data.receivedAt, ...rankListed(rows, q) };
      if (!page.rows.length) missing(state, 'daily.stocks', 'NO_MATCHING_ROWS');
      report.stocks = page;
    }
  } else {
    if (q.index) {
      const raw = await observe(state, 'daily.index', () =>
        dependencies.market?.twseIndex?.({}, state.context),
      );
      const check = IndexReadSchema.safeParse(raw);
      if (check.success) {
        report.index = check.data;
        record('daily.index', check.data.source, check.data.data.day, check.data.complete);
      } else missing(state, 'daily.index', 'UNVERIFIED_DAILY_INDEX');
    }
    const rates = q.treasury;
    if (rates) {
      const raw = await observe(state, 'daily.yields', () =>
        dependencies.market?.parCurve?.(rates, state.context),
      );
      const check = TreasuryReadSchema.safeParse(raw);
      if (check.success && check.data.data.year === rates.year) {
        report.rates = check.data;
        record(
          'daily.yields',
          check.data.source,
          check.data.data.observation.day,
          check.data.complete,
        );
      } else missing(state, 'daily.yields', 'UNVERIFIED_CURVE');
    }
  }
  return DailyReportSchema.parse(report);
}
