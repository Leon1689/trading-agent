import { ledgerSourceAlreadyRecorded, ledgerSourceAccountMismatch } from './ledger-source.ts';
import { fail, assertOpeningCoverage } from './options-ledger.ts';
import { ledgerCorrectionTotals } from './ledger-correction.ts';
import type {
  LedgerState,
  LedgerDeliverySource,
  LedgerOptionOpenEvidence,
} from './options-ledger-types.ts';
export interface LedgerOptionOpenInput {
  revision: number;
  bindingRevision: number;
  symbol: string;
  strategy: 'CC' | 'CSP';
  source: LedgerDeliverySource;
  asOf: string;
  contracts: number;
  grossCents: number;
  feesCents: number;
  contractRef: string;
  relatedTradeId: string | null;
  note: string;
}
/** A manually reconciled actual opening receipt, never a forecast or an execution authorization. */
export function reviewedOptionOpen(
  original: LedgerState,
  input: LedgerOptionOpenInput,
  tradeId: string,
): {
  state: LedgerState;
  before: ReturnType<typeof ledgerCorrectionTotals>;
  after: ReturnType<typeof ledgerCorrectionTotals>;
  cash: { currency: 'USD'; netOptionCashCents: number; brokerBalanceChanged: false };
} {
  const position = original.positions[input.symbol];
  if (!position?.openingCoverage) fail('新增实际开仓前须明确期初净额的截止和覆盖范围。');
  if (input.asOf < position.asOf || input.asOf <= position.openingCoverage.throughDate)
    fail('开仓日期早于持仓基准或与期初覆盖重叠，请先核对历史。');
  for (const value of [input.contracts, input.grossCents, input.feesCents])
    if (!Number.isSafeInteger(value) || value < 0) fail('开仓张数和金额须为非负精确整数。');
  if (input.contracts < 1) fail('开仓张数须为正整数。');
  if (!/^[\w-]{1,120}$/.test(tradeId) || original.trades.some((row) => row.id === tradeId))
    fail('开仓记录编号无效或已存在。');
  if (ledgerSourceAlreadyRecorded(original, input.source))
    fail('该账户来源事件已记录，不能重复计入。');
  if (ledgerSourceAccountMismatch(original, input.symbol, input.source.accountId))
    fail('该标的已有另一账户的来源，请先核对归属。');
  if (input.relatedTradeId !== null) {
    const related = original.trades.find((row) => row.id === input.relatedTradeId);
    if (
      !related ||
      related.symbol !== input.symbol ||
      related.strategy !== input.strategy ||
      related.date > input.asOf
    )
      fail('滚仓关联须为同标的同策略且不晚于本次的原交易。');
  }
  const net = BigInt(input.grossCents) - BigInt(input.feesCents);
  if (net > BigInt(Number.MAX_SAFE_INTEGER) || net < BigInt(-Number.MAX_SAFE_INTEGER))
    fail('开仓净现金超出整数分范围。');
  const evidence: LedgerOptionOpenEvidence = {
    source: structuredClone(input.source),
    asOf: input.asOf,
    contracts: input.contracts,
    grossCents: input.grossCents,
    feesCents: input.feesCents,
    contractRef: input.contractRef,
    relatedTradeId: input.relatedTradeId,
  };
  const state = structuredClone(original);
  state.trades.push({
    id: tradeId,
    symbol: input.symbol,
    strategy: input.strategy,
    status: 'open',
    contracts: input.contracts,
    grossCents: input.grossCents,
    buybackCents: 0,
    feesCents: input.feesCents,
    date: input.asOf,
    note: input.note,
    openEvidence: evidence,
  });
  assertOpeningCoverage(position, state.trades);
  return {
    state,
    before: ledgerCorrectionTotals(original, input.symbol),
    after: ledgerCorrectionTotals(state, input.symbol),
    cash: { currency: 'USD', netOptionCashCents: Number(net), brokerBalanceChanged: false },
  };
}
