import { TaifexReadSchema, matchesTaifex } from '../../contracts/src/taifex-options.ts';
import type { TaifexPage } from '../../contracts/src/taifex-options.ts';
import type { TradingTaskInput } from '../../contracts/src/trading-tasks.ts';
import type { TradingTaskDependencies } from '../../domain/src/trading-task-ports.ts';
import { TradingTaskError, requireScope, observe, missing } from './tasks/common.ts';
import type { TaskState } from './tasks/common.ts';

export async function researchTaifex(
  input: TradingTaskInput<'research_market'>,
  dependencies: Pick<TradingTaskDependencies, 'market'>,
  state: TaskState,
): Promise<TaifexPage | null> {
  requireScope(state, 'market');
  const q = input.taifex;
  if (
    !q ||
    input.inspectEventFiles ||
    input.symbols.length ||
    input.fileIds.length ||
    Object.entries(input).some(
      ([k, v]) =>
        !['question', 'taifex', 'symbols', 'fileIds', 'inspectEventFiles'].includes(k) &&
        v !== undefined,
    )
  )
    throw new TradingTaskError('TAIFEX_ONLY', '交易所期权日表不支持与其他查询或计算混用。');
  const value = await observe(state, 'taifex', () =>
    dependencies.market?.taifexOptions?.(q, state.context),
  );
  const check = TaifexReadSchema.safeParse(value);
  if (!check.success || !matchesTaifex(q, value)) {
    missing(state, 'taifex', q.snapshot ? 'REFRESH_SNAPSHOT' : 'UNVERIFIED_OPTION_CHAIN');
    return null;
  }
  const data = check.data.data;
  state.sources.push(
    { label: 'taifex.DailyMarketReportOpt', source: 'taifex', asOf: data.tradingDay },
    { label: 'taifex.DailyOptionsDelta', source: 'taifex', asOf: null },
  );
  missing(state, 'taifex.deltaAsOf', 'EFFECTIVE_TIME_UNCONFIRMED');
  missing(state, 'taifex.ivGammaThetaVega', 'NOT_PUBLISHED');
  if (data.unmapped) missing(state, 'taifex.expiry', 'UNMATCHED_CONTRACTS');
  if (data.unusedMetrics) missing(state, 'taifex.delta', 'UNMATCHED_METRICS');
  if (data.missingDelta) missing(state, 'taifex.delta', 'MISSING_DELTA');
  if (!data.rows.length) missing(state, 'taifex.rows', 'NO_MATCHING_ROWS');
  return data;
}
