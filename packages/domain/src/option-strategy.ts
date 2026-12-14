import { priceOptionDomain } from './option-pricing.ts';
import type { OptionAssumptions } from './option-pricing.ts';
import { assertTrading as requireThat } from './trading-error.ts';
import type { SignedGreeks, GreekKey } from './portfolio-risk.ts';
type CommonLeg = { side: 'BUY' | 'SELL'; quantity: number; entryPrice: number };
export type StrategyLeg = CommonLeg &
  (
    | { assetClass: 'STOCK' }
    | {
        assetClass: 'OPTION';
        right: 'CALL' | 'PUT';
        strike: number;
        expiration: string;
        multiplier: number;
        standardDeliverableVerified: true;
        volatility?: number;
      }
  );
type NormalizedLeg = StrategyLeg & { id: number; multiplier: number };
type Valuation =
  | Omit<Extract<OptionAssumptions, { model: 'BLACK_SCHOLES' }>, 'right' | 'strike' | 'volatility'>
  | Omit<Extract<OptionAssumptions, { model: 'CRR' }>, 'right' | 'strike' | 'volatility'>;
export interface OptionStrategyInput {
  currency: 'USD';
  underlying: string;
  totalFees: number;
  legs: StrategyLeg[];
  valuation?: Valuation;
  maxSpot?: number;
}
const round = (value: number): number => Number(value.toFixed(8));
function at<T>(rows: T[], index: number): T {
  const value = rows[index];
  requireThat(value !== undefined, 'INVALID_STRATEGY', '组合曲线数据缺失。');
  return value;
}
/** Same-expiry theoretical payoff only. No execution or margin authority. */
export function analyzeOptionStrategyDomain(input: OptionStrategyInput): OptionStrategyReport {
  const fees = input.totalFees;
  const expiries = new Set<string>();
  const legs: NormalizedLeg[] = input.legs.map((leg, index) => {
    if (leg.assetClass === 'OPTION') expiries.add(leg.expiration);
    return { ...leg, multiplier: leg.assetClass === 'OPTION' ? leg.multiplier : 1, id: index + 1 };
  });
  requireThat(
    expiries.size === 1,
    'UNSUPPORTED_EXPIRY',
    '到期损益仅支持同一到期日，跨期组合需独立情景模型。',
  );
  const factor = (leg: NormalizedLeg): number =>
    (leg.side === 'BUY' ? 1 : -1) * leg.quantity * leg.multiplier;
  const payoff = (spot: number): number =>
    legs.reduce(
      (sum, leg) =>
        sum +
        factor(leg) *
          ((leg.assetClass === 'STOCK'
            ? spot
            : Math.max(leg.right === 'CALL' ? spot - leg.strike : leg.strike - spot, 0)) -
            leg.entryPrice),
      -fees,
    );
  const knots = [
    ...new Set([0, ...legs.filter((l) => l.assetClass === 'OPTION').map((l) => l.strike)]),
  ].sort((a, b) => a - b);
  const breakEven: number[] = [];
  const zeroIntervals: { from: number; to: number | null }[] = [];
  const addRoot = (value: number): void => {
    const x = round(value);
    if (!breakEven.includes(x)) breakEven.push(x);
  };
  for (let i = 0; i < knots.length - 1; i++) {
    const a = at(knots, i);
    const b = at(knots, i + 1);
    const pa = payoff(a);
    const pb = payoff(b);
    if (Math.abs(pa) < 1e-8 && Math.abs(pb) < 1e-8) zeroIntervals.push({ from: a, to: b });
    else {
      if (Math.abs(pa) < 1e-8) addRoot(a);
      if (Math.abs(pb) < 1e-8) addRoot(b);
      if (pa * pb < 0) addRoot(a - (pa * (b - a)) / (pb - pa));
    }
  }
  const end = at(knots, knots.length - 1);
  const endValue = payoff(end);
  const slope = legs.reduce(
    (n, l) => n + (l.assetClass === 'STOCK' || l.right === 'CALL' ? factor(l) : 0),
    0,
  );
  if (slope === 0 && Math.abs(endValue) < 1e-8) zeroIntervals.push({ from: end, to: null });
  else if (slope !== 0 && end - endValue / slope >= end) addRoot(end - endValue / slope);
  const values = knots.map(payoff);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const maxProfit = slope > 0 ? null : round(Math.max(0, high));
  const maxLoss = slope < 0 ? null : round(Math.max(0, -low));
  let greeks: SignedGreeks | null = null;
  const missing: string[] = [];
  if (input.valuation) {
    const v = input.valuation;
    const names: GreekKey[] = [
      'delta',
      'gamma',
      'thetaPerDay',
      'vegaPerPercentagePoint',
      'rhoPerPercentagePoint',
    ];
    greeks = {
      delta: 0,
      gamma: 0,
      thetaPerDay: 0,
      vegaPerPercentagePoint: 0,
      rhoPerPercentagePoint: 0,
    };
    for (const leg of legs) {
      if (leg.assetClass === 'STOCK') {
        if (greeks.delta !== null) greeks.delta += factor(leg);
        continue;
      }
      if (leg.volatility === undefined) {
        missing.push(`leg_${leg.id}_volatility`);
        greeks = null;
        break;
      }
      const result = priceOptionDomain({
        ...v,
        right: leg.right,
        strike: leg.strike,
        volatility: leg.volatility,
      });
      for (const key of names)
        greeks[key] =
          greeks[key] === null || result.greeks[key] === null
            ? null
            : greeks[key] + factor(leg) * result.greeks[key];
    }
  } else missing.push('valuation_inputs_and_greeks');
  const maxSpot = input.maxSpot === undefined ? Math.max(end * 1.5, 1) : input.maxSpot;
  requireThat(maxSpot >= end, 'INVALID_STRATEGY', '曲线价格上界不能低于最大行权价。');
  const points = [
    ...new Set([
      ...knots,
      ...breakEven.filter((x) => x <= maxSpot),
      ...Array.from({ length: 81 }, (_, i) => round((maxSpot * i) / 80)),
    ]),
  ].sort((a, b) => a - b);
  return {
    underlying: input.underlying,
    expiration: [...expiries][0],
    currency: 'USD',
    legs,
    totalFees: fees,
    netEntryCashFlow: round(-legs.reduce((n, l) => n + factor(l) * l.entryPrice, 0) - fees),
    maxProfit,
    maxLoss,
    unboundedProfit: slope > 0,
    unboundedLoss: slope < 0,
    breakEven: breakEven.sort((a, b) => a - b),
    zeroProfitIntervals: zeroIntervals,
    payoffCurve: points.map((spot) => ({ spot, profit: round(payoff(spot)) })),
    greeks,
    greekUnits:
      'USD portfolio sensitivity; delta per $1, theta per day, vega/rho per percentage point',
    missing,
    assumptions: [
      'Same underlying and expiry; standard unadjusted deliverables',
      'Expiry intrinsic value only; no early assignment, exercise cash needs, dividends, borrow or financing costs',
      'Greeks are theoretical estimates at supplied valuation inputs; not broker margin',
    ],
    orderSubmissionEnabled: false,
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type OptionStrategyReport = {
  underlying: string;
  expiration: string | undefined;
  currency: string;
  legs: NormalizedLeg[];
  totalFees: number;
  netEntryCashFlow: number;
  maxProfit: number | null;
  maxLoss: number | null;
  unboundedProfit: boolean;
  unboundedLoss: boolean;
  breakEven: number[];
  zeroProfitIntervals: { from: number; to: number | null }[];
  payoffCurve: { spot: number; profit: number }[];
  greeks: SignedGreeks | null;
  greekUnits: string;
  missing: string[];
  assumptions: string[];
  orderSubmissionEnabled: boolean;
};
