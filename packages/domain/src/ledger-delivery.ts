import { ledgerSourceAlreadyRecorded, ledgerSourceAccountMismatch } from './ledger-source.ts';
import { previewAssignment, importedCents, fail } from './options-ledger.ts';
import { ledgerCorrectionTotals } from './ledger-correction.ts';
import type {
  LedgerState,
  LedgerAssignment,
  LedgerDeliverySource,
} from './options-ledger-types.ts';
export interface LedgerDeliveryInput {
  revision: number;
  bindingRevision: number;
  symbol: string;
  tradeId: string;
  source: LedgerDeliverySource;
  asOf: string;
  strikeCents: number;
  stockFeesCents: number;
  assignedNominalCostCents: number | null;
  multiplier: number;
  standardDeliverableVerified: true;
}
function safe(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < -BigInt(Number.MAX_SAFE_INTEGER))
    fail('交割现金金额超出精确整数分范围。');
  return Number(value);
}
export function deliveryCash(
  strategy: 'CC' | 'CSP',
  record: LedgerAssignment,
): {
  currency: 'USD';
  grossStockCashCents: number;
  stockFeesCents: number;
  netStockCashCents: number;
  basis: 'CALCULATED_FROM_REVIEWED_DELIVERY';
  brokerBalanceChanged: false;
} {
  const gross =
    BigInt(record.shares) * BigInt(record.strikeCents) * (strategy === 'CSP' ? -1n : 1n);
  return {
    currency: 'USD',
    grossStockCashCents: safe(gross),
    stockFeesCents: record.stockFeesCents,
    netStockCashCents: safe(gross - BigInt(record.stockFeesCents)),
    basis: 'CALCULATED_FROM_REVIEWED_DELIVERY',
    brokerBalanceChanged: false,
  };
}
function totals(
  state: LedgerState,
  symbol: string,
): ReturnType<typeof ledgerCorrectionTotals> & { personalCostPerShare: number | null } {
  const result = ledgerCorrectionTotals(state, symbol);
  return {
    ...result,
    personalCostPerShare:
      result.shares !== null && result.shares > 0 && result.nominalCostCents !== null
        ? Number(BigInt(result.nominalCostCents) - BigInt(result.netOptionCashCents)) /
          100 /
          result.shares
        : null,
  };
}
/** Reconciled human evidence, not a provider claim or an executable stock transfer. */
export function reviewedDelivery(
  original: LedgerState,
  input: LedgerDeliveryInput,
): {
  state: LedgerState;
  strategy: 'CC' | 'CSP';
  contracts: number;
  deliveredShares: number;
  transferredLossCents: number;
  before: ReturnType<typeof totals>;
  after: ReturnType<typeof totals>;
  cash: ReturnType<typeof deliveryCash>;
} {
  if (input.standardDeliverableVerified !== true) fail('请先核对普通股票交割物及乘数。');
  const trade = original.trades.find((row) => row.id === input.tradeId);
  if (!trade || trade.symbol !== input.symbol) fail('交割交易不存在或不属于所选标的。');
  if (ledgerSourceAlreadyRecorded(original, input.source))
    fail('此账户来源事件已记录；不能重复记为交割。');
  if (ledgerSourceAccountMismatch(original, input.symbol, input.source.accountId))
    fail('同一标的账本已包含另一账户的来源，请先分清独立账本。');
  if ((trade.strategy === 'CC') !== (input.assignedNominalCostCents !== null))
    fail('CC需核对交割股票原成本；CSP不得填写卖出股票成本。');
  const preview = previewAssignment(original, {
    tradeId: input.tradeId,
    asOf: input.asOf,
    multiplier: input.multiplier,
    strike: importedCents(input.strikeCents, '执行价'),
    stockFees: importedCents(input.stockFeesCents, '股票交割费'),
    ...(input.assignedNominalCostCents === null
      ? {}
      : { assignedNominalCost: importedCents(input.assignedNominalCostCents, '交割股票原成本') }),
  });
  const state = structuredClone(original);
  state.positions[input.symbol] = preview.position;
  const changed = state.trades.find((row) => row.id === input.tradeId);
  if (!changed) fail('交割交易缺失。');
  changed.status = 'assigned';
  changed.assignment = { ...preview.record, deliveryEvidence: { ...input.source } };
  return {
    state,
    strategy: trade.strategy,
    contracts: trade.contracts,
    deliveredShares: preview.record.shares,
    transferredLossCents: preview.record.lossTransferredCents,
    before: totals(original, input.symbol),
    after: totals(state, input.symbol),
    cash: deliveryCash(trade.strategy, preview.record),
  };
}
