import { quantFail as fail } from './quant-errors.ts';
export interface OptionEconomics {
  right: 'CALL' | 'PUT';
  spot: number;
  strike: number;
  timeYears: number;
  rate: number;
  dividendYield: number;
}
export type OptionModel = { model: 'BLACK_SCHOLES' } | { model: 'CRR'; steps: number };
export type OptionAssumptions = OptionEconomics & OptionModel & { volatility: number };
export type IvAssumptions = OptionEconomics &
  OptionModel & {
    targetPrice: number;
    minVol: number;
    maxVol: number;
    tolerance: number;
    maxIterations: number;
  };
export interface OptionGreeks {
  delta: number | null;
  gamma: number | null;
  thetaPerDay: number | null;
  vegaPerPercentagePoint: number | null;
  rhoPerPercentagePoint: number | null;
}
interface CorePrice {
  price: number;
  greeks: OptionGreeks;
  warnings: string[];
}
export interface OptionPrice extends CorePrice {
  model: 'BLACK_SCHOLES' | 'CRR';
  modelVersion: string;
  exerciseStyle: 'AMERICAN' | 'EUROPEAN';
  assumptions: OptionAssumptions;
  units: Record<string, string>;
  executableQuote: false;
}
export type IvResult =
  | (OptionPrice & {
      volatility: number;
      converged: true;
      iterations: number;
      absolutePriceError: number;
    })
  | {
      volatility: null;
      converged: false;
      iterations: number;
      absolutePriceError: number;
      bracket: number[];
      reason: 'ITERATION_LIMIT';
      executableQuote: false;
    };
export interface ScenarioInput {
  option: OptionAssumptions;
  signedContracts: number;
  multiplier: number;
  shocks: { spotChangePct: number; volatilityChange: number; daysElapsed: number }[];
}
const allFinite = (x: OptionGreeks): boolean =>
  Object.values(x).every((v) => v === null || Number.isFinite(v));
const YEAR_DAYS = 365;
const QUANT_VERSION = 'quant-1.0.0';
// Bound synchronous lattice work before it can monopolize the authenticated Host event loop.
const MAX_LATTICE_UPDATES = 50000000;
function checkLatticeBudget(p: OptionModel & { timeYears: number }, trees: number): void {
  if (
    p.model === 'CRR' &&
    p.timeYears > 0 &&
    (trees * (p.steps + 1) * (p.steps + 2)) / 2 > MAX_LATTICE_UPDATES
  ) {
    fail(
      'Requested lattice work exceeds 50000000 updates; reduce steps, scenarios or iteration budget',
      'COMPUTE_BUDGET_EXCEEDED',
    );
  }
}

// Integrating the normal density by its convergent odd-power series avoids a low-precision CDF approximation.
function normalCdf(x: number): number {
  if (x <= -8.3) return 0;
  if (x >= 8.3) return 1;
  let sum = x;
  let term = x;
  for (let n = 1; n < 200; n++) {
    term *= (x * x) / (2 * n + 1);
    const next = sum + term;
    if (next === sum) break;
    sum = next;
  }
  return Math.max(0, Math.min(1, 0.5 + sum * normalPdf(x)));
}
const normalPdf = (x: number): number => Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);
const intrinsic = (right: 'CALL' | 'PUT', spot: number, strike: number): number =>
  Math.max(right === 'CALL' ? spot - strike : strike - spot, 0);

function validateAssumptions(p: OptionAssumptions): void {
  if (
    ![p.spot, p.strike, p.timeYears, p.rate, p.dividendYield, p.volatility].every(
      Number.isFinite,
    ) ||
    p.spot <= 0 ||
    p.spot > 1e9 ||
    p.strike <= 0 ||
    p.strike > 1e9 ||
    p.timeYears < 0 ||
    p.timeYears > 50 ||
    Math.abs(p.rate) > 2 ||
    Math.abs(p.dividendYield) > 2 ||
    p.volatility < 0 ||
    p.volatility > 5
  )
    fail('Pricing assumptions are outside their supported range');
  if (p.model === 'CRR' && (!Number.isInteger(p.steps) || p.steps < 3 || p.steps > 2000))
    fail('CRR needs 3–2000 explicit steps');
}
function bs(p: OptionAssumptions): CorePrice {
  const { spot: S, strike: K, timeYears: T, rate: r, dividendYield: q, volatility: v, right } = p;
  const sign = right === 'CALL' ? 1 : -1;
  const ds = Math.exp(-q * T);
  const dk = Math.exp(-r * T);
  if (T === 0 || v === 0) {
    const difference = T === 0 ? S - K : S * ds - K * dk;
    return {
      price: Math.max(sign * difference, 0),
      greeks: {
        delta: difference === 0 ? null : sign * difference > 0 ? sign * ds : 0,
        gamma: null,
        thetaPerDay: null,
        vegaPerPercentagePoint: null,
        rhoPerPercentagePoint: null,
      },
      warnings: [
        T === 0
          ? 'Expired option: time/volatility Greeks are undefined'
          : 'Zero-volatility degenerate limit: only price and non-kink Delta are reported',
      ],
    };
  }
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r - q + (v * v) / 2) * T) / (v * sqrtT);
  const d2 = d1 - v * sqrtT;
  const density = normalPdf(d1);
  const nd1 = normalCdf(sign * d1);
  const nd2 = normalCdf(sign * d2);
  return {
    price: Math.max(0, sign * (S * ds * nd1 - K * dk * nd2)),
    greeks: {
      delta: sign * ds * nd1,
      gamma: (ds * density) / (S * v * sqrtT),
      thetaPerDay:
        ((-S * ds * density * v) / (2 * sqrtT) -
          sign * r * K * dk * nd2 +
          sign * q * S * ds * nd1) /
        YEAR_DAYS,
      vegaPerPercentagePoint: S * ds * density * sqrtT * 0.01,
      rhoPerPercentagePoint: sign * K * T * dk * nd2 * 0.01,
    },
    warnings: [],
  };
}

function crrTree(
  p: OptionEconomics & { model: 'CRR'; steps: number; volatility: number },
  levels = false,
): { price: number; levels: number[][]; u: number; d: number; dt: number } {
  const {
    spot: S,
    strike: K,
    timeYears: T,
    rate: r,
    dividendYield: q,
    volatility: v,
    right,
    steps: n,
  } = p;
  if (T === 0) return { price: intrinsic(right, S, K), levels: [], u: 1, d: 1, dt: 0 };
  if (v === 0)
    fail(
      'CRR requires positive volatility; use a positive-volatility limit or an explicit deterministic exercise model',
    );
  const dt = T / n;
  const u = Math.exp(v * Math.sqrt(dt));
  const d = 1 / u;
  const probability = (Math.exp((r - q) * dt) - d) / (u - d);
  const discount = Math.exp(-r * dt);
  if (probability < 0 || probability > 1)
    fail(
      'CRR risk-neutral probability is outside [0,1]; increase steps or revise assumptions',
      'MODEL_UNSTABLE',
    );
  const values = Array.from({ length: n + 1 }, (_, j) =>
    intrinsic(right, S * Math.exp((2 * j - n) * Math.log(u)), K),
  );
  const saved: number[][] = [];
  for (let level = n - 1; level >= 0; level--) {
    for (let j = 0; j <= level; j++) {
      const stock = S * Math.exp((2 * j - level) * Math.log(u));
      values[j] = Math.max(
        intrinsic(right, stock, K),
        discount * (probability * values[j + 1]! + (1 - probability) * values[j]!),
      );
    }
    if (levels && level <= 2) saved[level] = values.slice(0, level + 1);
  }
  return { price: values[0]!, levels: saved, u, d, dt };
}

/** Price one unit of underlying; rate, yield and volatility are decimals, not percentages.
 * @param {object} input Explicit model and option assumptions; CRR means American exercise and requires steps.
 * @returns {object} Model value, unit-labelled Greeks, warnings and the exact normalized assumptions.
 */
export function priceOptionDomain(p: OptionAssumptions): OptionPrice {
  validateAssumptions(p);
  checkLatticeBudget(p, 5);
  let result: CorePrice;
  if (p.model === 'BLACK_SCHOLES' || p.timeYears === 0) result = bs(p);
  else {
    const tree = crrTree(p, true);
    const [low, high] = tree.levels[1]!;
    const [ll, mid, hh] = tree.levels[2]!;
    if (
      low === undefined ||
      high === undefined ||
      ll === undefined ||
      mid === undefined ||
      hh === undefined
    )
      fail('Incomplete CRR Greek levels', 'MODEL_UNSTABLE');
    const deltaHigh = (hh - mid) / (p.spot * (tree.u ** 2 - 1));
    const deltaLow = (mid - ll) / (p.spot * (1 - tree.d ** 2));
    const dv = Math.min(0.0001, p.volatility / 2);
    const dr = 0.0001;
    result = {
      price: tree.price,
      greeks: {
        delta: (high - low) / (p.spot * (tree.u - tree.d)),
        gamma: (deltaHigh - deltaLow) / ((p.spot * (tree.u ** 2 - tree.d ** 2)) / 2),
        thetaPerDay: (mid - tree.price) / (2 * tree.dt * YEAR_DAYS),
        vegaPerPercentagePoint:
          ((crrTree({ ...p, volatility: p.volatility + dv }).price -
            crrTree({ ...p, volatility: p.volatility - dv }).price) /
            (2 * dv)) *
          0.01,
        rhoPerPercentagePoint:
          ((crrTree({ ...p, rate: p.rate + dr }).price -
            crrTree({ ...p, rate: p.rate - dr }).price) /
            (2 * dr)) *
          0.01,
      },
      warnings: [
        'CRR finite lattice estimate; Greeks may vary with steps and around exercise boundaries',
        'Continuous dividend yield only; discrete dividends and adjusted deliverables are not modelled',
      ],
    };
  }
  if (!allFinite(result.greeks) || !Number.isFinite(result.price))
    fail(
      'Pricing became non-finite; inputs are outside the stable numerical range',
      'MODEL_UNSTABLE',
    );
  return {
    ...result,
    model: p.model,
    modelVersion: QUANT_VERSION,
    exerciseStyle: p.model === 'CRR' ? 'AMERICAN' : 'EUROPEAN',
    assumptions: p,
    units: {
      price: 'currency per underlying unit',
      delta: 'underlying units per option unit',
      gamma: 'delta per 1 currency spot change',
      thetaPerDay: 'currency per calendar day (annual derivative / 365)',
      vegaPerPercentagePoint: 'currency per 0.01 absolute IV change',
      rhoPerPercentagePoint: 'currency per 0.01 absolute rate change',
    },
    executableQuote: false,
  };
}

/** Infer volatility using a caller-specified bracket, tolerance and iteration budget.
 * @param {object} input Pricing assumptions plus targetPrice, minVol, maxVol, tolerance and maxIterations.
 * @returns {object} Solved IV and model output, or a clear non-convergence state without invented IV.
 */
export function impliedVolatilityDomain(input: IvAssumptions): IvResult {
  const { targetPrice, minVol, maxVol, tolerance, maxIterations, ...p } = input;
  validateAssumptions({ ...p, volatility: minVol });
  validateAssumptions({ ...p, volatility: maxVol });
  if (p.timeYears === 0)
    fail('An expired option has no identifiable implied volatility', 'IV_UNIDENTIFIABLE');
  const target = targetPrice;
  let low = minVol;
  let high = maxVol;
  if (low >= high) fail('minVol must be less than maxVol');
  const budget = maxIterations;
  if (
    !Number.isInteger(budget) ||
    budget < 1 ||
    budget > 200 ||
    !Number.isFinite(target) ||
    target < 0 ||
    target > 1e9 ||
    !Number.isFinite(tolerance) ||
    tolerance < 1e-12 ||
    tolerance > 1 ||
    low <= 0
  )
    fail('Invalid IV bracket, tolerance or iteration budget');
  checkLatticeBudget(p, budget + 8); // Bracket, inclusive solver loop and final five-tree Greeks.
  const value = (vol: number): number =>
    p.model === 'BLACK_SCHOLES'
      ? bs({ ...p, volatility: vol }).price
      : crrTree({ ...p, volatility: vol }).price;
  let lowValue = value(low);
  let highValue = value(high);
  if (target < lowValue - tolerance || target > highValue + tolerance)
    fail(
      'targetPrice is outside the attainable prices of the requested volatility bracket',
      'IV_NOT_BRACKETED',
    );
  for (let iteration = 0; iteration <= budget; iteration++) {
    const vol =
      iteration === 0 && Math.abs(lowValue - target) <= tolerance
        ? low
        : iteration === 0 && Math.abs(highValue - target) <= tolerance
          ? high
          : (low + high) / 2;
    const modelPrice = value(vol);
    const error = modelPrice - target;
    if (Math.abs(error) <= tolerance)
      return {
        volatility: vol,
        converged: true,
        iterations: iteration,
        absolutePriceError: Math.abs(error),
        ...priceOptionDomain({ ...p, volatility: vol }),
      };
    if (iteration === budget)
      return {
        volatility: null,
        converged: false,
        iterations: iteration,
        absolutePriceError: Math.abs(error),
        bracket: [low, high],
        reason: 'ITERATION_LIMIT',
        executableQuote: false,
      };
    if (error < 0) {
      low = vol;
      lowValue = modelPrice;
    } else {
      high = vol;
      highValue = modelPrice;
    }
  }
  return fail('IV solver exhausted its declared budget', 'MODEL_UNSTABLE');
}
/** Reprice user-defined shocks without modifying positions or projecting deterministic market outcomes.
 * @param {object} input option, shocks, signedContracts and a verified multiplier.
 * @returns {object} Base model value and signed hypothetical position changes.
 */
export function optionScenarioDomain(input: ScenarioInput): OptionScenarioReport {
  const p = input.option;
  const contracts = input.signedContracts;
  const multiplier = input.multiplier;
  const shocks = input.shocks;
  if (
    !Number.isInteger(contracts) ||
    Math.abs(contracts) > 1000000 ||
    !Number.isInteger(multiplier) ||
    multiplier < 1 ||
    multiplier > 1000000 ||
    shocks.length > 100
  )
    fail('Invalid scenario quantity, verified multiplier or scenario count');
  checkLatticeBudget(p, (shocks.length + 1) * 5);
  const base = priceOptionDomain(p);
  const rows = shocks.map((shock) => {
    const { spotChangePct, volatilityChange, daysElapsed } = shock;
    if (
      ![spotChangePct, volatilityChange, daysElapsed].every(Number.isFinite) ||
      spotChangePct < -0.999999 ||
      spotChangePct > 100 ||
      volatilityChange < -5 ||
      volatilityChange > 5 ||
      daysElapsed < 0 ||
      daysElapsed > 18250
    )
      fail('Scenario shock is outside its supported range');
    const result = priceOptionDomain({
      ...p,
      spot: p.spot * (1 + spotChangePct),
      volatility: p.volatility + volatilityChange,
      timeYears: Math.max(0, p.timeYears - daysElapsed / YEAR_DAYS),
    });
    return {
      shock: { spotChangePct, volatilityChange, daysElapsed },
      price: result.price,
      positionValue: result.price * contracts * multiplier,
      pnl: (result.price - base.price) * contracts * multiplier,
      greeks: result.greeks,
      warnings: result.warnings,
    };
  });
  return {
    base,
    signedContracts: contracts,
    multiplier,
    basePositionValue: base.price * contracts * multiplier,
    rows,
    units: 'hypothetical currency amounts; no cash flow or ledger entry',
    executableQuote: false,
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type OptionScenarioReport = {
  base: OptionPrice;
  signedContracts: number;
  multiplier: number;
  basePositionValue: number;
  rows: {
    shock: { spotChangePct: number; volatilityChange: number; daysElapsed: number };
    price: number;
    positionValue: number;
    pnl: number;
    greeks: OptionGreeks;
    warnings: string[];
  }[];
  units: string;
  executableQuote: boolean;
};
