import { longOptionBook } from './long-options.ts';
import { assertOpeningCoverage, fail } from './options-ledger.ts';
import type { LedgerState } from './options-ledger-types.ts';

import type {
  LedgerCorrectionRequest,
  LedgerCorrectionField,
  LedgerCorrectionTotals,
} from './ledger-correction-types.ts';

/** Existing facts are corrected explicitly; identities, assignment and unknown metadata survive. */
export function correctedLedgerState(
  original: LedgerState,
  request: LedgerCorrectionRequest,
): { state: LedgerState; differences: LedgerCorrectionField[] } {
  const state = structuredClone(original);
  const patch = request.correction;
  const differences: LedgerCorrectionField[] = [];
  function record(
    field: LedgerCorrectionField['field'],
    before: string | number,
    after: string | number,
  ): void {
    if (before !== after) differences.push({ field, before, after });
  }
  if (patch.kind === 'POSITION') {
    const position = state.positions[request.symbol];
    if (!position) fail('更正只能用于已存在的持仓。');
    if (patch.shares === 0 && patch.nominalCostCents !== 0) fail('零股持仓不能保留名义成本。');
    if (
      state.trades.some(
        (trade) =>
          trade.symbol === request.symbol && trade.assignment && trade.assignment.date > patch.asOf,
      )
    )
      fail('持仓日期不能早于已保存的交割记录。');
    for (const field of [
      'shares',
      'nominalCostCents',
      'openingNetCents',
      'asOf',
      'note',
    ] as const) {
      record(field, position[field], patch[field]);
    }
    Object.assign(position, {
      shares: patch.shares,
      nominalCostCents: patch.nominalCostCents,
      openingNetCents: patch.openingNetCents,
      asOf: patch.asOf,
      note: patch.note,
    });
    assertOpeningCoverage(position, state.trades);
  } else {
    const trade = state.trades.find((row) => row.id === patch.tradeId);
    if (!trade || trade.symbol !== request.symbol) fail('更正交易不存在或不属于所选标的。');
    if (trade.status === 'open' && patch.buybackCents > 0)
      fail('未平仓交易不能通过更正现金流记录买回；请先核对实际平仓状态。');
    if (trade.assignment && patch.date > trade.assignment.date)
      fail('原交易日期不能晚于已保存的交割日期。');
    for (const field of ['grossCents', 'buybackCents', 'feesCents', 'date', 'note'] as const)
      record(field, trade[field], patch[field]);
    Object.assign(trade, {
      grossCents: patch.grossCents,
      buybackCents: patch.buybackCents,
      feesCents: patch.feesCents,
      date: patch.date,
      note: patch.note,
    });
    const position = state.positions[request.symbol];
    if (position) assertOpeningCoverage(position, state.trades);
  }
  if (!differences.length) fail('没有需要保存的差异。');
  return { state, differences };
}

export function ledgerCorrectionTotals(state: LedgerState, symbol: string): LedgerCorrectionTotals {
  const position = state.positions[symbol];
  let net =
    BigInt(position?.openingNetCents ?? 0) +
    (longOptionBook(state, fail).totals.get(symbol)?.net ?? 0n);
  for (const trade of state.trades.filter((row) => row.symbol === symbol))
    net += BigInt(trade.grossCents) - BigInt(trade.buybackCents) - BigInt(trade.feesCents);
  if (net > BigInt(Number.MAX_SAFE_INTEGER) || net < BigInt(-Number.MAX_SAFE_INTEGER))
    fail('更正后的累计现金流超出安全整数范围。');
  return {
    shares: position?.shares ?? null,
    nominalCostCents: position?.nominalCostCents ?? null,
    netOptionCashCents: Number(net),
  };
}

/** Select only the editable fields; historical unknown metadata is never used as an input patch. */
export function ledgerCorrectionPatch(
  state: LedgerState,
  correction: { kind: 'POSITION' | 'OPTION_CASH_FLOW'; symbol: string; tradeId: string | null },
): LedgerCorrectionRequest['correction'] {
  let patch: LedgerCorrectionRequest['correction'];
  if (correction.kind === 'POSITION') {
    if (correction.tradeId !== null) fail('持仓更正的原始身份无效。');
    const row = state.positions[correction.symbol];
    if (!row) fail('原更正前持仓不可用。');
    patch = {
      kind: 'POSITION',
      shares: row.shares,
      nominalCostCents: row.nominalCostCents,
      openingNetCents: row.openingNetCents,
      asOf: row.asOf,
      note: row.note,
    };
  } else {
    const row = state.trades.find(
      (item) => item.id === correction.tradeId && item.symbol === correction.symbol,
    );
    if (!row) fail('原更正前交易不可用。');
    patch = {
      kind: 'OPTION_CASH_FLOW',
      tradeId: row.id,
      grossCents: row.grossCents,
      buybackCents: row.buybackCents,
      feesCents: row.feesCents,
      date: row.date,
      note: row.note,
    };
  }
  return patch;
}

/** Reverses only the fields of one audited correction; every other stored fact must be identical. */
export function reversedLedgerCorrection(
  current: LedgerState,
  previous: LedgerState,
  correction: { kind: 'POSITION' | 'OPTION_CASH_FLOW'; symbol: string; tradeId: string | null },
): { state: LedgerState; differences: LedgerCorrectionField[] } {
  const patch = ledgerCorrectionPatch(previous, correction);
  const result = correctedLedgerState(current, {
    revision: current.revision,
    symbol: correction.symbol,
    reason: 'Reverse audited correction',
    sourceRef: 'Verified ledger history',
    correction: patch,
  });
  // A reversal cannot silently restore unrelated facts or metadata from a historical snapshot.
  if (JSON.stringify(result.state) !== JSON.stringify({ ...previous, revision: current.revision }))
    fail('更正前后包含其他变化，不能通过撤销更正恢复。');
  return result;
}
