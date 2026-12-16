import { fixed, formatted, SCALE } from './wheel-brief-values.ts';
import { fail } from './options-ledger.ts';
interface CashFlows {
  openingNet: string;
  shortSales: string;
  shortBuybacks: string;
  longBuys: string;
  longSales: string;
  optionFees: string;
}
interface CostInput {
  currency: 'USD';
  shares: string;
  nominalCost: string;
  optionCash: { netPremium: string } | CashFlows;
}
function value(text: string, allowNegative = false, quantity = false): bigint {
  const exact = fixed(text);
  if (
    exact === null ||
    (!allowNegative && exact < 0n) ||
    exact % (quantity ? 100n : 1000000n) !== 0n
  )
    fail('账本金额须为整笔美元分，股数最多六位小数。');
  return exact;
}
/** N is the remaining stock cost, excluding option flows. Both long and short legs settle as
 * cash, never as another realised P&L line. No multiplying by lot size, no interim rounding. */
export function stockCost(
  input: CostInput,
  basis: 'HYPOTHETICAL' | 'PERSONAL_LEDGER',
): {
  basis: 'HYPOTHETICAL' | 'PERSONAL_LEDGER';
  currency: 'USD';
  shares: string;
  nominalCost: string;
  netPremium: string;
  flows: CashFlows | null;
  nominalPerShare: string | null;
  actualPerShare: string | null;
  offsetPerShare: string | null;
  adjustedTotal: string | null;
} {
  const q = value(input.shares, false, true);
  const n = value(input.nominalCost);
  const cash = input.optionCash;
  if (q === 0n && n !== 0n) fail('股数为零时剩余名义成本须为零。');
  const net =
    'netPremium' in cash
      ? value(cash.netPremium, true)
      : value(cash.openingNet, true) +
        value(cash.shortSales) -
        value(cash.shortBuybacks) -
        value(cash.longBuys) +
        value(cash.longSales) -
        value(cash.optionFees);
  const unit = (total: bigint): string | null => (q > 0n ? formatted((total * SCALE) / q) : null);
  return {
    basis,
    currency: input.currency,
    shares: input.shares,
    nominalCost: input.nominalCost,
    netPremium: formatted(net)!,
    flows: 'netPremium' in cash ? null : cash,
    nominalPerShare: unit(n),
    actualPerShare: unit(n - net),
    offsetPerShare: unit(net),
    adjustedTotal: q === 0n ? null : formatted(n - net),
  };
}
