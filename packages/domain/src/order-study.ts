import { TradingError } from './trading-error.ts';

interface Identity {
  symbol: string;
  conid: number;
}
type Instrument = Identity &
  ({ assetClass: 'STOCK' } | { assetClass: 'OPTION'; multiplier: number });
type Leg = Instrument & { side: 'BUY' | 'SELL'; ratio: number };
interface Boundary {
  trigger: string;
  limit: string;
}
type Rule =
  | { kind: 'COMBO'; legs: Leg[]; netSide: 'MAX_DEBIT' | 'MIN_CREDIT'; netLimit: string }
  | {
      kind: 'PRICE_CONDITION';
      leg: Leg;
      reference: Identity & { assetClass: 'STOCK' };
      threshold: string;
      operator: 'GTE' | 'LTE';
      limit: string;
    }
  | { kind: 'STOP_LIMIT'; leg: Leg; stop: Boundary }
  | { kind: 'TAKE_PROFIT_LIMIT'; leg: Leg; profit: Boundary }
  | { kind: 'OCO'; leg: Leg; stop: Boundary; profit: Boundary };
interface Specification {
  rule: Rule;
  units: number;
  fees: string;
  startsAt: string;
  expiresAt: string;
  maxAgeSeconds: number;
}
type Price = Identity & {
  unit: 'PER_UNDERLYING_UNIT' | 'PER_SHARE';
  bid: string;
  ask: string;
  last: string;
};
interface Observation {
  prices: Price[];
  asOf: string;
}
interface LegResult {
  conid: number;
  quantity: number;
  side: 'BUY' | 'SELL';
  price: string;
  signedAmountMinor: string;
}
interface Calculation {
  match: 'NONE' | 'STOP' | 'TAKE_PROFIT' | 'CONDITION' | 'COMBO';
  limitSatisfied: boolean | null;
  suppressed: 'TAKE_PROFIT' | 'STOP' | null;
  priceNetMinor: string | null;
  cashFlowAfterFeesMinor: string | null;
  legs: LegResult[];
}
function cents(value: string): bigint {
  const [whole, frac = ''] = value.split('.');
  return BigInt(whole + frac.padEnd(2, '0'));
}
function pricesFor(rule: Rule, observation: Observation): (leg: Instrument) => Price {
  const required: Instrument[] = rule.kind === 'COMBO' ? rule.legs : [rule.leg];
  if (rule.kind === 'PRICE_CONDITION' && rule.reference.conid !== rule.leg.conid)
    required.push(rule.reference);
  const quotes = new Map(observation.prices.map((p) => [p.conid, p]));
  const reject = (): never => {
    throw new TradingError(
      'STUDY_QUOTES_MISMATCH',
      '报价须完整覆盖同批次的全部合约和触发标的，且代码、单位均匹配。',
      409,
    );
  };
  if (required.length !== quotes.size || quotes.size !== observation.prices.length) reject();
  const get = (leg: Instrument): Price => {
    const p = quotes.get(leg.conid);
    if (
      !p ||
      p.symbol !== leg.symbol ||
      p.unit !== (leg.assetClass === 'OPTION' ? 'PER_UNDERLYING_UNIT' : 'PER_SHARE')
    )
      return reject();
    return p;
  };
  required.forEach(get);
  return get;
}
function triggered(
  rule: Exclude<Rule, { kind: 'COMBO' }>,
  get: (leg: Instrument) => Price,
): {
  match: 'STOP' | 'TAKE_PROFIT' | 'CONDITION';
  limit: string;
} | null {
  if (rule.kind === 'PRICE_CONDITION') {
    const last = cents(get(rule.reference).last);
    const yes =
      rule.operator === 'GTE' ? last >= cents(rule.threshold) : last <= cents(rule.threshold);
    return yes ? { match: 'CONDITION', limit: rule.limit } : null;
  }
  const last = cents(get(rule.leg).last);
  const buy = rule.leg.side === 'BUY';
  if ('stop' in rule && (buy ? last >= cents(rule.stop.trigger) : last <= cents(rule.stop.trigger)))
    return { match: 'STOP', limit: rule.stop.limit };
  if (
    'profit' in rule &&
    (buy ? last <= cents(rule.profit.trigger) : last >= cents(rule.profit.trigger))
  )
    return { match: 'TAKE_PROFIT', limit: rule.profit.limit };
  return null;
}
/** One explicitly supplied observation. A local trigger is not a fill, reservation or broker event. */
export function studyOutcome(
  spec: Specification,
  observation: Observation,
  now: number,
): Calculation {
  const at = Date.parse(observation.asOf);
  const start = Date.parse(spec.startsAt);
  if (
    at < start ||
    at > now ||
    now >= Date.parse(spec.expiresAt) ||
    now - at > spec.maxAgeSeconds * 1000
  )
    throw new TradingError('STUDY_TIME_INVALID', '报价超龄、在未来或不在规则有效期内。', 409);
  const rule = spec.rule;
  const get = pricesFor(rule, observation);
  const hit = rule.kind === 'COMBO' ? null : triggered(rule, get);
  if (!hit && rule.kind !== 'COMBO')
    return {
      match: 'NONE',
      limitSatisfied: null,
      suppressed: null,
      priceNetMinor: null,
      cashFlowAfterFeesMinor: null,
      legs: [],
    };
  let net = 0n;
  const legs = (rule.kind === 'COMBO' ? rule.legs : [rule.leg]).map((leg): LegResult => {
    const p = get(leg);
    const price = leg.side === 'BUY' ? p.ask : p.bid;
    const signed =
      (leg.side === 'BUY' ? 1n : -1n) *
      cents(price) *
      BigInt(leg.ratio) *
      BigInt(leg.assetClass === 'OPTION' ? leg.multiplier : 1);
    net += signed;
    return {
      conid: leg.conid,
      quantity: spec.units * leg.ratio,
      side: leg.side,
      price,
      signedAmountMinor: String(signed * BigInt(spec.units)),
    };
  });
  const limitSatisfied =
    rule.kind === 'COMBO'
      ? net <= (rule.netSide === 'MAX_DEBIT' ? 1n : -1n) * cents(rule.netLimit)
      : !!hit &&
        (rule.leg.side === 'BUY'
          ? cents(get(rule.leg).ask) <= cents(hit.limit)
          : cents(get(rule.leg).bid) >= cents(hit.limit));
  const match = hit?.match ?? (limitSatisfied ? 'COMBO' : 'NONE');
  return {
    match,
    limitSatisfied,
    suppressed: rule.kind === 'OCO' ? (match === 'STOP' ? 'TAKE_PROFIT' : 'STOP') : null,
    priceNetMinor: String(net),
    cashFlowAfterFeesMinor: String(-net * BigInt(spec.units) - cents(spec.fees)),
    legs,
  };
}
