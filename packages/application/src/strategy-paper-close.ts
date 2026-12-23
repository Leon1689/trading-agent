import type { ArenaDetail, ArenaRun } from '../../contracts/src/strategy-arena.ts';
import type {
  PaperCloseRequest,
  PaperCloseResult,
} from '../../contracts/src/strategy-paper-close.ts';
import { PaperCloseResultSchema } from '../../contracts/src/strategy-paper-close.ts';
import { arenaPerformance } from '../../domain/src/strategy-arena.ts';
import { adjustedStrategyPerformance } from '../../domain/src/strategy-flow-adjustment.ts';
import { standardOptionSymbol } from '../../domain/src/strategy-paper-check.ts';
import { strategyQuantityUnits } from '../../domain/src/strategy-settlement.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

function unavailable(): never {
  throw new TradingError(
    'PAPER_STATEMENT_SCOPE',
    '请核对模拟账户、策略版本和所选区间的日结单日期。',
    409,
  );
}

// The statement is supplied by the human. Only the NAV observations are replaced for this
// comparison. The strategy's existing flow convention and unknowns do not change.
function recalculate(
  detail: ArenaDetail,
  days: PaperCloseRequest['days'],
): PaperCloseResult['performance'] {
  const { row, range, points, cashFlowAdjustment } = detail;
  if (!row.performance || days.length !== points.length) return null;
  const perf = cashFlowAdjustment
    ? adjustedStrategyPerformance({ adjustment: cashFlowAdjustment, points: days }, range)
    : arenaPerformance(
        days.map((p) => ({ date: p.date, value: p.valueCents / 100, cash: null, positions: [] })),
        0,
        range,
      );
  if (!perf || perf.basis === 'INITIAL_CAPITAL' || perf.basis !== row.performance.basis)
    return null;
  return { basis: perf.basis, totalReturn: perf.totalReturn, maxDrawdown: perf.maxDrawdown };
}

export function comparePaperCloses(
  detail: ArenaDetail,
  run: ArenaRun,
  query: PaperCloseRequest,
  context: { selectedAccountId?: string; signal?: AbortSignal },
  now: number,
): PaperCloseResult {
  const { accountId, selectionRevision } = query;
  const { row, reconciliation } = detail;
  if (!query.dedicatedAccountConfirmed || context.selectedAccountId !== accountId)
    throw new TradingError('SCOPE_DENIED', '请本人选择并核对专用的模拟账户。', 403);
  if (
    row.kind !== 'SIMULATION' ||
    row.currency !== 'USD' ||
    row.dataAuthority !== 'USER_IMPORTED_RECORDS' ||
    !reconciliation ||
    reconciliation.accountLabel !== accountId ||
    !run.positionValues ||
    run.runId !== row.runId ||
    run.versionId !== row.versionId ||
    !Number.isFinite(now)
  )
    unavailable();
  const balances = new Map(reconciliation.balances.map((p) => [p.date, p]));
  const points = new Map(detail.points.map((p) => [p.date, p.positions]));
  const marks = new Map(run.positionValues.map((p) => [p.date, p.values]));
  const instruments = new Map(reconciliation.instruments.map((p) => [p.symbol, p]));
  // Compare only a declared day, never infer a zero from a missing statement field.
  const netByDay = new Map<string, bigint>();
  for (const flow of detail.cashFlowAdjustment?.flows ?? []) {
    netByDay.set(flow.date, (netByDay.get(flow.date) ?? 0n) + BigInt(flow.amountCents));
  }
  const days = query.days.map((day) => {
    context.signal?.throwIfAborted();
    const balance = balances.get(day.date);
    const held = points.get(day.date);
    const values = marks.get(day.date);
    if (!balance || !held || !values || Date.parse(day.date + 'T00:00:00Z') > now) unavailable();
    const issues = new Set<PaperCloseResult['days'][number]['issues'][number]>();
    if (
      day.netDepositsCents !== undefined &&
      day.date > detail.range.from &&
      BigInt(day.netDepositsCents) !== (netByDay.get(day.date) ?? 0n)
    )
      issues.add('NET_DEPOSITS');
    if (day.cashCents !== balance.cashCents) issues.add('CASH');
    if (day.valueCents !== balance.valueCents) issues.add('NAV');
    if (!day.positions) issues.add('NO_POSITIONS');
    else {
      const byKey = new Map(day.positions.map((p) => [p.asset + '/' + p.symbol, p]));
      const prices = new Map(values.map((p) => [p.symbol, p.marketValueCents]));
      for (const item of held) {
        const asset = instruments.get(item.symbol);
        const occ = asset?.assetClass === 'OPTION' ? standardOptionSymbol(asset) : null;
        const key = asset?.assetClass === 'OPTION' ? 'OPT/' + occ : 'STK/' + item.symbol;
        const observed = byKey.get(key);
        if (!asset || !observed) {
          issues.add('INSTRUMENT');
          continue;
        }
        byKey.delete(key);
        if (strategyQuantityUnits(item.quantity) !== BigInt(observed.quantityE8))
          issues.add('QUANTITY');
        if (prices.get(item.symbol) !== observed.marketValueCents) issues.add('MARK');
      }
      if (byKey.size) issues.add('INSTRUMENT');
    }
    return { date: day.date, issues: [...issues] };
  });
  return PaperCloseResultSchema.parse({
    accountId,
    selectionRevision,
    basis: 'USER_SELECTED_STATEMENTS',
    expected: detail.points.length,
    days,
    performance: days.some((d) => d.issues.includes('NET_DEPOSITS'))
      ? null
      : recalculate(detail, query.days),
  });
}
