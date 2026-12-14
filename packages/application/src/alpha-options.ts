import {
  AlphaReadSchema,
  matchesAlpha,
  needsAlphaCompute,
} from '../../contracts/src/alpha-options.ts';
import type { AlphaPage } from '../../contracts/src/alpha-options.ts';
import type { TradingTaskInput } from '../../contracts/src/trading-tasks.ts';
import type { TradingTaskDependencies } from '../../domain/src/trading-task-ports.ts';
import { TradingTaskError, requireScope, observe, missing } from './tasks/common.ts';
import type { TaskState } from './tasks/common.ts';

export async function researchAlpha(
  input: TradingTaskInput<'research_market'>,
  dependencies: Pick<TradingTaskDependencies, 'market'>,
  state: TaskState,
): Promise<AlphaPage | null> {
  requireScope(state, 'market');
  const q = input.alphaOptions;
  if (
    !q ||
    input.inspectEventFiles ||
    input.symbols.length ||
    input.fileIds.length ||
    Object.entries(input).some(
      ([k, v]) =>
        !['question', 'alphaOptions', 'symbols', 'fileIds', 'inspectEventFiles'].includes(k) &&
        v !== undefined,
    )
  )
    throw new TradingTaskError('ALPHA_ONLY', '历史期权查询需要独立的市场数据请求。');
  if (needsAlphaCompute(q)) requireScope(state, 'compute');
  const value = await observe(state, 'alphaOptions', () =>
    dependencies.market?.alphaOptions?.(q, state.context),
  );
  const check = AlphaReadSchema.safeParse(value);
  if (!check.success || !matchesAlpha(q, value)) {
    missing(state, 'alphaOptions', q.snapshot ? 'REFRESH_SNAPSHOT' : 'UNVERIFIED_OPTION_CHAIN');
    return null;
  }
  const data = check.data.data;
  state.sources.push({
    label: 'alphavantage.HISTORICAL_OPTIONS',
    source: 'alphavantage',
    asOf: data.tradingDay,
  });
  missing(state, 'alphaOptions.fieldTimes', 'EFFECTIVE_TIME_UNCONFIRMED');
  missing(state, 'alphaOptions.units', 'METRIC_SCALE_UNVERIFIED');
  missing(state, 'alphaOptions.multiplier', 'NOT_PUBLISHED');
  if (data.access === 'DEMO') missing(state, 'alphaOptions.access', 'DEMO_ONLY');
  if (!data.rows.length) missing(state, 'alphaOptions.rows', 'NO_MATCHING_ROWS');
  for (const [field, count] of Object.entries(data.missing)) {
    if (count > 0) missing(state, 'alphaOptions.' + field, 'MISSING_SOURCE_VALUES');
  }
  return data;
}
