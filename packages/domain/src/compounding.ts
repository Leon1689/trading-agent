import { TradingError } from './trading-error.ts';

export interface CompoundingInput {
  principal: number;
  annualRate: number;
  years: number;
  annualContribution?: number;
  contributionTiming?: 'END_OF_YEAR' | 'START_OF_YEAR';
  currency?: string;
  priorResult?: number;
}

interface CashFlowRow {
  year: number;
  openingBalance: number;
  contribution: number;
  growth: number;
  balance: number;
}

function finite(value: number): number {
  if (!Number.isFinite(value))
    throw new TradingError('CALCULATION_RANGE', '复利结果超出有限数值范围。');
  return value;
}

/** Annual fixed-rate research scenario, not a ledger or an estimate of realized returns. */
export function calculateCompounding(input: CompoundingInput): CompoundingReport {
  const { principal, annualRate, years } = input;
  const annualContribution = input.annualContribution ?? 0;
  const contributionTiming = input.contributionTiming ?? 'END_OF_YEAR';
  if (
    !Number.isFinite(principal) ||
    principal < 0 ||
    !Number.isFinite(annualRate) ||
    annualRate < -1 ||
    !Number.isInteger(years) ||
    years < 0 ||
    years > 100 ||
    !Number.isFinite(annualContribution) ||
    annualContribution < 0 ||
    !['END_OF_YEAR', 'START_OF_YEAR'].includes(contributionTiming) ||
    (input.priorResult !== undefined && !Number.isFinite(input.priorResult))
  )
    throw new TradingError('INVALID_INPUT', '请核对本金、利率、整年期限与追加金额。');
  let balance = principal;
  const series: CashFlowRow[] = [
    { year: 0, openingBalance: principal, contribution: 0, growth: 0, balance },
  ];
  for (let year = 1; year <= years; year++) {
    const openingBalance = balance;
    if (contributionTiming === 'START_OF_YEAR')
      balance = finite(finite(openingBalance + annualContribution) * (1 + annualRate));
    else balance = finite(openingBalance * (1 + annualRate) + annualContribution);
    const growth = finite(balance - openingBalance - annualContribution);
    series.push({ year, openingBalance, contribution: annualContribution, growth, balance });
  }
  const totalContributions = finite(annualContribution * years);
  const contributedCapital = finite(principal + totalContributions);
  const totalGrowth = finite(balance - contributedCapital);
  const absoluteTolerance = Math.max(1e-9, Math.abs(balance) * 1e-12);
  const difference = input.priorResult === undefined ? null : finite(balance - input.priorResult);
  const assumptions: string[] = [];
  if (input.annualContribution === undefined)
    assumptions.push('旧调用未给追加金额，按既有零追加口径计算；请核对。');
  if (input.contributionTiming === undefined)
    assumptions.push('旧调用未给追加时点，按既有年末追加口径计算；请核对。');
  if (!input.currency) assumptions.push('未声明币种，仅使用输入货币单位，不推断USD或换汇。');
  return {
    calculationVersion: 'annual-compounding-v1' as const,
    principal,
    annualRate,
    years,
    annualContribution,
    contributionTiming,
    currency: input.currency ?? null,
    formula:
      contributionTiming === 'END_OF_YEAR'
        ? 'B[t] = B[t-1] × (1 + r) + A'
        : 'B[t] = (B[t-1] + A) × (1 + r)',
    result: balance,
    totalContributions,
    contributedCapital,
    totalGrowth,
    series,
    assumptions,
    comparison:
      input.priorResult === undefined || difference === null
        ? null
        : {
            providedResult: input.priorResult,
            recalculatedResult: balance,
            difference,
            absoluteTolerance,
            status:
              Math.abs(difference) <= absoluteTolerance
                ? ('MATCH_WITHIN_TOLERANCE' as const)
                : ('DIFFERENT' as const),
            reason:
              '按本次输入及追加时点重新计算；前次值仅供比对，不覆盖计算结果，也不推断其错误原因。',
          },
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type CompoundingReport = {
  calculationVersion: 'annual-compounding-v1';
  principal: number;
  annualRate: number;
  years: number;
  annualContribution: number;
  contributionTiming: 'END_OF_YEAR' | 'START_OF_YEAR';
  currency: string | null;
  formula: string;
  result: number;
  totalContributions: number;
  contributedCapital: number;
  totalGrowth: number;
  series: CashFlowRow[];
  assumptions: string[];
  comparison: {
    providedResult: number;
    recalculatedResult: number;
    difference: number;
    absoluteTolerance: number;
    status: 'MATCH_WITHIN_TOLERANCE' | 'DIFFERENT';
    reason: string;
  } | null;
};
