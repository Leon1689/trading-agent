import { ledgerSourceAlreadyRecorded, ledgerSourceAccountMismatch } from './ledger-source.ts';
import { fail } from './options-ledger.ts';
import { ledgerCorrectionTotals } from './ledger-correction.ts';
import type { LedgerState, LedgerDeliverySource, LedgerTrade } from './options-ledger-types.ts';
export interface LedgerOptionCloseInput {
  revision: number;
  bindingRevision: number;
  symbol: string;
  tradeId: string;
  source: LedgerDeliverySource;
  asOf: string;
  contracts: number;
  openingGrossCents: number;
  openingFeesCents: number;
  buybackCents: number;
  closingFeesCents: number;
}
function safe(value: bigint): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) fail('平仓金额超出精确整数分范围。');
  return Number(value);
}
function integer(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0) fail('平仓数量和金额须为非负精确整数。');
  return BigInt(value);
}
interface OptionCloseCalculation {
  state: LedgerState;
  closedTradeId: string;
  remainingContracts: number;
  before: ReturnType<typeof ledgerCorrectionTotals>;
  after: ReturnType<typeof ledgerCorrectionTotals>;
  cash: {
    currency: 'USD';
    buybackCents: number;
    closingFeesCents: number;
    netOptionCashCents: number;
    brokerBalanceChanged: false;
  };
}
/** Explicit allocation of old cash plus new actual buyback; no proportional assumptions. */
export function reviewedOptionClose(
  original: LedgerState,
  input: LedgerOptionCloseInput,
  splitId: string,
): OptionCloseCalculation {
  const trade = original.trades.find((row) => row.id === input.tradeId);
  if (!trade || trade.symbol !== input.symbol) fail('平仓交易不存在或不属于所选标的。');
  if (
    trade.status !== 'open' ||
    trade.assignment ||
    trade.closeEvidence ||
    trade.buybackCents !== 0
  )
    fail('只能记录尚未处理交割或买回的未平仓交易。');
  const count = integer(input.contracts);
  const total = integer(trade.contracts);
  const gross = integer(input.openingGrossCents);
  const openingFees = integer(input.openingFeesCents);
  const buyback = integer(input.buybackCents);
  const closingFees = integer(input.closingFeesCents);
  if (count === 0n || count > total) fail('本次平仓张数须为正整数且不得超过未平仓张数。');
  if (gross > integer(trade.grossCents) || openingFees > integer(trade.feesCents))
    fail('分配的原权利金或原费用超过该笔记录。');
  if (
    count === total &&
    (gross !== BigInt(trade.grossCents) || openingFees !== BigInt(trade.feesCents))
  )
    fail('全部平仓须分配全部原权利金与原费用。');
  if (input.asOf < trade.date) fail('实际平仓日期不能早于原开仓日期。');
  if (ledgerSourceAlreadyRecorded(original, input.source)) fail('该账户平仓来源事件已记录。');
  if (ledgerSourceAccountMismatch(original, input.symbol, input.source.accountId))
    fail('该标的已有另一账户的平仓来源，请先核对归属。');
  const partial = count < total;
  const closedTradeId = partial ? splitId : trade.id;
  if (
    partial &&
    (!/^[\w-]{1,120}$/.test(splitId) || original.trades.some((row) => row.id === splitId))
  )
    fail('拆分记录编号无效或已存在。');
  const evidence = {
    source: structuredClone(input.source),
    sourceTradeId: trade.id,
    asOf: input.asOf,
    contracts: input.contracts,
    openingGrossCents: input.openingGrossCents,
    openingFeesCents: input.openingFeesCents,
    buybackCents: input.buybackCents,
    closingFeesCents: input.closingFeesCents,
  };
  const closed: LedgerTrade = {
    ...(partial ? {} : structuredClone(trade)),
    id: closedTradeId,
    symbol: trade.symbol,
    strategy: trade.strategy,
    status: 'closed',
    contracts: input.contracts,
    grossCents: input.openingGrossCents,
    buybackCents: input.buybackCents,
    feesCents: safe(openingFees + closingFees),
    date: trade.date,
    note: trade.note,
    closeEvidence: evidence,
  };
  const state = structuredClone(original);
  const index = state.trades.findIndex((row) => row.id === trade.id);
  if (partial) {
    state.trades[index] = {
      ...state.trades[index]!,
      contracts: safe(total - count),
      grossCents: safe(BigInt(trade.grossCents) - gross),
      feesCents: safe(BigInt(trade.feesCents) - openingFees),
    };
    state.trades.push(closed);
  } else state.trades[index] = closed;
  return {
    state,
    closedTradeId,
    remainingContracts: safe(total - count),
    before: ledgerCorrectionTotals(original, input.symbol),
    after: ledgerCorrectionTotals(state, input.symbol),
    cash: {
      currency: 'USD' as const,
      buybackCents: input.buybackCents,
      closingFeesCents: input.closingFeesCents,
      netOptionCashCents: 0 - safe(buyback + closingFees),
      brokerBalanceChanged: false as const,
    },
  };
}
