import { wheelFreshness } from './wheel-freshness.ts';
import type { WheelFreshness } from './wheel-freshness.ts';
import { QuantError } from './quant-errors.ts';
export type WheelCheck = 'PASS' | 'FAIL' | 'UNKNOWN' | 'NOT_APPLICABLE';
export type WheelRisk = boolean | 'PASS' | 'FAIL' | 'UNKNOWN' | null;
export interface WheelContract {
  id: string;
  strategy: 'CC' | 'CSP';
  symbol: string;
  currency?: string | null;
  contracts?: number | null;
  multiplier?: number | null;
  strike?: string | number | null;
  standardDeliverableVerified?: boolean | null;
  expectedPremium?: string | number | null;
}
export interface WheelReservation {
  id: string;
  symbol: string;
  shares?: string | number | null;
}
export interface WheelInput {
  strategy: 'CC' | 'CSP';
  symbol: string;
  currency: string;
  position?: {
    shares?: string | number | null;
    nominalCost?: string | number | null;
    netPremium?: string | number | null;
    confirmed?: boolean | null;
  } | null;
  candidates?: WheelContract[] | null;
  existingObligations?: WheelContract[] | null;
  stockReservations?: WheelReservation[] | null;
  cash?: {
    amount?: string | number | null;
    basis?: string | null;
    confirmed?: boolean | null;
    settledOnlyConfirmed?: boolean | null;
    deductedReserves?:
      | {
          obligationId: string;
          currency: string;
          amount: string | number;
        }[]
      | null;
  } | null;
  cashBuffer?: string | number | null;
  estimatedFees?: string | number | null;
  dataQuality?: {
    fresh?: boolean | null;
    asOf?: string | null;
    checkedAt?: string | null;
    maxAgeMs?: number | null;
    reconciled?: boolean | null;
    complete?: boolean | null;
  } | null;
  riskChecks?: {
    willingToTakeAssignment?: WheelRisk;
    batchPolicyConfirmed?: boolean | null;
    liquidity?: WheelRisk;
    eventRisk?: WheelRisk;
    concentration?: WheelRisk;
  } | null;
}
const QUANT_VERSION = 'quant-1.0.0';
function fail(message: string, code?: string): never {
  throw new QuantError(message, code);
}
const SCALE = 1000000n;
function fixed(value: string | number, name: string, { signed = false } = {}): bigint {
  const text = String(value);
  if (!/^-?\d+(?:\.\d{1,6})?$/.test(text))
    fail(`${name} must be a decimal with at most six places`);
  const [whole, fraction = ''] = text.replace(/^-/, '').split('.');
  if (whole === undefined) fail(`${name} is invalid`);
  const absolute = BigInt(whole) * SCALE + BigInt(fraction.padEnd(6, '0'));
  const result = text.startsWith('-') ? -absolute : absolute;
  if (
    (!signed && result < 0n) ||
    result > 1000000000000n * SCALE ||
    result < -1000000000000n * SCALE
  )
    fail(`${name} is outside its supported range`);
  return result;
}
function decimal(n: bigint, scale = SCALE): string {
  const absolute = n < 0n ? -n : n;
  const places = scale.toString().length - 1;
  const fraction = (absolute % scale).toString().padStart(places, '0').replace(/0+$/, '');
  return `${n < 0n ? '-' : ''}${absolute / scale}${fraction ? `.${fraction}` : ''}`;
}
const ratio = (n: bigint, denominator: bigint): string | null =>
  denominator === 0n ? null : decimal((n * 1000000000000n) / denominator, 1000000000000n);
const optional = <T, R>(value: T | null | undefined, parse: (value: T) => R): R | null =>
  value === null || value === undefined ? null : parse(value);
function uniqueRows<T extends { id: string }>(
  rows: T[] | null | undefined,
  name: string,
): T[] | null {
  if (rows === null || rows === undefined) return null;
  const byId = new Map<string, T>();
  for (const row of rows) {
    if (byId.has(row.id) && JSON.stringify(byId.get(row.id)) !== JSON.stringify(row))
      fail(`${name}: the same id contains conflicting records`, 'DUPLICATE_CONFLICT');
    byId.set(row.id, row);
  }
  return [...byId.values()];
}

/** Exact confirmed-ledger analysis only; this result never grants order authority. */
export function analyzeWheelDomain(input: WheelInput): WheelAnalysisReport {
  const strategy = input.strategy;
  const symbol = input.symbol;
  const currency = input.currency;
  const checks: Record<string, WheelCheck> = {};
  const blockingReasons: string[] = [];
  const reviewReasons: string[] = [];
  const check = (name: string, state: WheelCheck, reason?: string): void => {
    checks[name] = state;
    if (state === 'FAIL') blockingReasons.push(reason ?? name);
    if (state === 'UNKNOWN') reviewReasons.push(reason ?? name);
  };
  const confirm = (
    name: string,
    value: WheelRisk | undefined,
    unknownReason: string,
    failureReason: string,
  ): void => {
    if (value === true || value === 'PASS') check(name, 'PASS');
    else if (value === false || value === 'FAIL') check(name, 'FAIL', failureReason);
    else if (value === undefined || value === null || value === 'UNKNOWN')
      check(name, 'UNKNOWN', unknownReason);
    else fail(`${name} must be true/false or PASS/FAIL/UNKNOWN`);
  };
  const p = input.position ?? {};
  const q = optional(p.shares, (x) => fixed(x, 'position.shares'));
  const nominal = optional(p.nominalCost, (x) => fixed(x, 'position.nominalCost'));
  const premium = optional(p.netPremium, (x) => fixed(x, 'position.netPremium', { signed: true }));
  const actualNumerator = nominal !== null && premium !== null ? nominal - premium : null;
  if (q === 0n && nominal !== null && nominal !== 0n)
    fail('A zero-share position cannot have remaining nominal cost');
  const candidates = uniqueRows(input.candidates, 'candidates');
  if (!candidates?.length)
    check('candidate_set', 'UNKNOWN', 'No complete proposed candidate set was supplied');
  const existing = uniqueRows(input.existingObligations, 'existingObligations');
  const reservations = uniqueRows(input.stockReservations, 'stockReservations');
  if (existing === null)
    check(
      'existing_obligations',
      'UNKNOWN',
      'Existing obligations are unknown; provide an explicitly complete list',
    );
  if (strategy === 'CC' && reservations === null)
    check('stock_reservations', 'UNKNOWN', 'Other stock-sale reservations are unknown');
  const seen = new Set<string>();
  function contract(row: WheelContract, proposed: boolean): WheelContractAssessment {
    if (seen.has(row.id))
      fail(
        'An obligation/reservation id occurs in more than one input collection',
        'DUPLICATE_CONFLICT',
      );
    seen.add(row.id);
    const kind = row.strategy;
    const underlying = row.symbol;
    if (proposed && (kind !== strategy || underlying !== symbol))
      fail('All proposed candidates must match the requested strategy and symbol');
    const contracts = optional(row.contracts, (x) => BigInt(x));
    const multiplier = optional(row.multiplier, (x) => BigInt(x));
    const strike = optional(row.strike, (x) => fixed(x, 'strike'));
    if (strike === 0n) fail('strike must be positive');
    if (contracts === null || multiplier === null || strike === null || !row.currency)
      check(
        `contract:${row.id}`,
        'UNKNOWN',
        `Contract ${row.id} has missing quantity, multiplier, strike or currency`,
      );
    else if (row.currency !== currency)
      check(
        `currency:${row.id}`,
        'UNKNOWN',
        `Contract ${row.id} uses another currency; automatic FX coverage is not defined`,
      );
    if (
      (proposed || kind === 'CSP' || (strategy === 'CC' && underlying === symbol)) &&
      row.standardDeliverableVerified !== true
    )
      check(
        `deliverable:${row.id}`,
        'UNKNOWN',
        `Contract ${row.id} standard stock deliverable is not verified`,
      );
    return {
      id: row.id,
      kind,
      underlying,
      shares: contracts !== null && multiplier !== null ? contracts * multiplier * SCALE : null,
      strike,
      currency: row.currency ?? null,
      deliverableVerified: row.standardDeliverableVerified === true,
      compatibleCurrency: row.currency === currency,
      proposed,
    };
  }
  const current = (existing ?? []).map((row) => contract(row, false));
  const proposed = (candidates ?? []).map((row) => contract(row, true));
  let reservedShares = 0n;
  let proposedShares = 0n;
  let shareInputsKnown = existing !== null && reservations !== null;
  for (const row of current.filter((x) => x.kind === 'CC' && x.underlying === symbol)) {
    if (row.shares === null || !row.deliverableVerified || !row.compatibleCurrency)
      shareInputsKnown = false;
    else reservedShares += row.shares;
  }
  for (const row of reservations ?? []) {
    if (seen.has(row.id))
      fail(
        'Reservation duplicates an option obligation id; identify the underlying resource once',
        'DUPLICATE_CONFLICT',
      );
    seen.add(row.id);
    const shares = optional(row.shares, (x) => fixed(x, 'stockReservation.shares'));
    if (row.symbol === symbol) {
      if (shares === null) shareInputsKnown = false;
      else reservedShares += shares;
    }
  }
  for (const row of proposed.filter((x) => x.kind === 'CC')) {
    if (row.shares === null || !row.deliverableVerified || !row.compatibleCurrency)
      shareInputsKnown = false;
    else proposedShares += row.shares;
  }
  const putObligations = [...current, ...proposed].filter((row) => row.kind === 'CSP');
  const putDemand = (row: (typeof putObligations)[number]): bigint | null =>
    row.shares === null ||
    row.strike === null ||
    !row.compatibleCurrency ||
    !row.deliverableVerified
      ? null
      : (row.shares / SCALE) * row.strike;
  const sumDemand = (rows: typeof putObligations): bigint | null => {
    let total = 0n;
    for (const row of rows) {
      const value = putDemand(row);
      if (value === null) return null;
      total += value;
    }
    return total;
  };
  const existingDemand =
    existing === null ? null : sumDemand(putObligations.filter((row) => !row.proposed));
  const proposedDemand = !candidates?.length
    ? null
    : sumDemand(putObligations.filter((row) => row.proposed));
  const cashInputsKnown = existingDemand !== null && proposedDemand !== null;
  const cashDemand = (existingDemand ?? 0n) + (proposedDemand ?? 0n);
  const cash = input.cash ?? {};
  const cashAmount = optional(cash.amount, (x) => fixed(x, 'cash.amount'));
  const buffer = optional(input.cashBuffer, (x) => fixed(x, 'cashBuffer'));
  const fees = optional(input.estimatedFees, (x) => fixed(x, 'estimatedFees'));
  // AVAILABLE may already exclude some existing collateral. Credit only an
  // explicitly reconciled reserve against the same existing Put, once.
  let deductedReserves: bigint | null = cash.basis === 'GROSS_SETTLED' ? 0n : null;
  const reservesById = new Map<string, { amount: bigint; currency: string }>();
  if (strategy === 'CSP' && cash.basis === 'AVAILABLE') {
    check(
      'cash_settled_only',
      cash.settledOnlyConfirmed === true ? 'PASS' : 'UNKNOWN',
      'Available cash must explicitly exclude financing, unsettled funds and future premium',
    );
    check(
      'cash_reserve_scope',
      Array.isArray(cash.deductedReserves) ? 'PASS' : 'UNKNOWN',
      'The deducted reserve list must be explicitly reconciled, including an empty list when none exist',
    );
  }
  if (
    cash.basis === 'AVAILABLE' &&
    cash.deductedReserves !== null &&
    cash.deductedReserves !== undefined
  ) {
    let sum = 0n;
    let known = cash.settledOnlyConfirmed === true && existingDemand !== null;
    for (const reserve of cash.deductedReserves) {
      const amount = fixed(reserve.amount, 'cash.deductedReserves.amount');
      const prior = reservesById.get(reserve.obligationId);
      if (prior) {
        if (prior.amount !== amount || prior.currency !== reserve.currency)
          fail('Conflicting reserve values for the same obligation', 'DUPLICATE_CONFLICT');
        continue;
      }
      reservesById.set(reserve.obligationId, { amount, currency: reserve.currency });
      const obligation = current.find(
        (row) => row.id === reserve.obligationId && row.kind === 'CSP',
      );
      const demand = obligation ? putDemand(obligation) : null;
      if (demand === null || reserve.currency !== currency || amount > demand) {
        known = false;
        if (strategy === 'CSP')
          check(
            `cash_reserve:${reserve.obligationId}`,
            'UNKNOWN',
            `Reserve ${reserve.obligationId} must reference a verified existing Put in ${currency}, and cannot exceed its assignment demand`,
          );
      }
      sum += amount;
    }
    if (known) deductedReserves = sum;
  }
  if (cash.basis === 'GROSS_SETTLED' && cash.deductedReserves?.length) {
    deductedReserves = null;
    if (strategy === 'CSP')
      check(
        'cash_reserve_basis',
        'UNKNOWN',
        'Gross settled cash cannot also claim already-deducted obligation reserves',
      );
  }
  check(
    'estimated_fees',
    fees === null ? 'UNKNOWN' : 'PASS',
    'Estimated option fees are not explicitly provided',
  );
  let remainingCash: bigint | null = null;
  if (strategy === 'CC') {
    if (q === null || actualNumerator === null || p.confirmed !== true || q === 0n)
      check(
        'cc_cost',
        'UNKNOWN',
        'Confirmed positive shares, nominal cost and cumulative premium are required',
      );
    else {
      const violations = proposed.filter(
        (x) => x.strike !== null && x.strike * q <= actualNumerator * SCALE,
      );
      if (violations.length)
        check(
          'cc_cost',
          'FAIL',
          `CC strike must be strictly greater than pre-trade strategy cost: ${violations.map((x) => x.id).join(', ')}`,
        );
      else if (!proposed.length || proposed.some((x) => x.strike === null))
        check('cc_cost', 'UNKNOWN', 'Candidate strikes are incomplete');
      else check('cc_cost', 'PASS');
    }
    if (q === null || !shareInputsKnown || p.confirmed !== true || !proposed.length)
      check(
        'cc_share_coverage',
        'UNKNOWN',
        'Verified shares and all current/proposed reservations are required',
      );
    else
      check(
        'cc_share_coverage',
        reservedShares + proposedShares <= q ? 'PASS' : 'FAIL',
        'Existing and proposed covered calls and stock-sale reservations exceed confirmed shares',
      );
    checks.csp_cash_coverage = 'NOT_APPLICABLE';
  } else {
    checks.cc_cost = 'NOT_APPLICABLE';
    checks.cc_share_coverage = 'NOT_APPLICABLE';
    if (
      !cashInputsKnown ||
      cashAmount === null ||
      buffer === null ||
      fees === null ||
      cash.confirmed !== true ||
      deductedReserves === null
    )
      check(
        'csp_cash_coverage',
        'UNKNOWN',
        'Settled cash, complete obligations, fees and buffer are required; available cash also needs a verified per-obligation reserve list without financing or unsettled funds',
      );
    else {
      remainingCash = cashAmount - (cashDemand - deductedReserves) - buffer - fees;
      check(
        'csp_cash_coverage',
        remainingCash >= 0n ? 'PASS' : 'FAIL',
        'Cash cannot cover all existing and proposed CSP assignments plus fees and buffer',
      );
    }
  }
  const quality = input.dataQuality ?? {};
  const risks = input.riskChecks ?? {};
  const freshness = wheelFreshness(quality);
  check(
    'data_fresh',
    freshness.status,
    freshness.status === 'FAIL'
      ? 'Data age exceeds the explicitly supplied maximum age'
      : 'Data source time, evaluation time, maximum age or freshness confirmation is not verified',
  );
  for (const key of ['reconciled', 'complete'] as const) {
    if (quality[key] === true) check(`data_${key}`, 'PASS');
    else check(`data_${key}`, 'UNKNOWN', `Data quality ${key} is not verified`);
  }
  confirm(
    'assignment_willingness',
    risks.willingToTakeAssignment,
    'Assignment willingness is not confirmed',
    'The proposed assignment is not acceptable to the user',
  );
  if (strategy === 'CC') {
    if (risks.batchPolicyConfirmed === true) check('batch_policy', 'PASS');
    else
      check(
        'batch_policy',
        'UNKNOWN',
        'Assigned-lot cost/matching and any batch-specific threshold policy are not confirmed',
      );
  } else checks.batch_policy = 'NOT_APPLICABLE';
  for (const key of ['liquidity', 'eventRisk', 'concentration'] as const)
    confirm(
      `risk_${key}`,
      risks[key],
      `${key} has not been checked against explicit policy`,
      `${key} failed the configured policy`,
    );
  return {
    ruleVersion: 'consolidated-2026-11-21',
    calculationVersion: QUANT_VERSION,
    strategy,
    symbol,
    currency,
    decision: blockingReasons.length ? 'BLOCK' : reviewReasons.length ? 'MANUAL_REVIEW' : 'ALLOW',
    freshness,
    scenario: { candidates, existingObligations: existing, stockReservations: reservations },
    checks,
    blockingReasons,
    reviewReasons,
    position: {
      shares: q === null ? null : decimal(q),
      nominalCost: nominal === null ? null : decimal(nominal),
      netPremium: premium === null ? null : decimal(premium),
      actualCostPerShare:
        q !== null && q > 0n && actualNumerator !== null ? ratio(actualNumerator, q) : null,
      reservedShares: shareInputsKnown ? decimal(reservedShares) : null,
      proposedShares: shareInputsKnown ? decimal(proposedShares) : null,
      availableShares: q !== null && shareInputsKnown ? decimal(q - reservedShares) : null,
    },
    cashCoverage: {
      basis: cash.basis ?? null,
      confirmed: cash.confirmed === true,
      settledOnlyConfirmed: cash.basis === 'GROSS_SETTLED' || cash.settledOnlyConfirmed === true,
      currency,
      deductedExistingReserves: deductedReserves === null ? null : decimal(deductedReserves),
      requiredFromProvidedCash:
        cashInputsKnown && buffer !== null && fees !== null && deductedReserves !== null
          ? decimal(cashDemand + buffer + fees - deductedReserves)
          : null,
      existingAssignmentDemand: existingDemand === null ? null : decimal(existingDemand),
      proposedAssignmentDemand: proposedDemand === null ? null : decimal(proposedDemand),
      requiredCash:
        cashInputsKnown && buffer !== null && fees !== null
          ? decimal(cashDemand + buffer + fees)
          : null,
      shortfall: remainingCash === null ? null : decimal(remainingCash < 0n ? -remainingCash : 0n),
      obligations: putObligations.map((row) => {
        const demand = putDemand(row);
        return {
          id: row.id,
          source: row.proposed ? 'PROPOSED' : 'EXISTING',
          symbol: row.underlying,
          currency: row.currency,
          assignmentDemand: demand === null ? null : decimal(demand),
          deductedReserve:
            deductedReserves === null ? null : decimal(reservesById.get(row.id)?.amount ?? 0n),
        };
      }),
      cash: cashAmount === null ? null : decimal(cashAmount),
      assignmentDemand: cashInputsKnown ? decimal(cashDemand) : null,
      buffer: buffer === null ? null : decimal(buffer),
      fees: fees === null ? null : decimal(fees),
      remaining: remainingCash === null ? null : decimal(remainingCash),
    },
    orderSubmissionEnabled: false,
    requiresHumanApproval: true,
    scope:
      'Candidate analysis only; expected future premiums are excluded from current cost and cash',
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type WheelAnalysisReport = {
  ruleVersion: string;
  calculationVersion: string;
  strategy: 'CC' | 'CSP';
  symbol: string;
  currency: string;
  decision: 'ALLOW' | 'BLOCK' | 'MANUAL_REVIEW';
  freshness: WheelFreshness;
  scenario: {
    candidates: WheelContract[] | null;
    existingObligations: WheelContract[] | null;
    stockReservations: WheelReservation[] | null;
  };
  checks: Record<string, WheelCheck>;
  blockingReasons: string[];
  reviewReasons: string[];
  position: {
    shares: string | null;
    nominalCost: string | null;
    netPremium: string | null;
    actualCostPerShare: string | null;
    reservedShares: string | null;
    proposedShares: string | null;
    availableShares: string | null;
  };
  cashCoverage: {
    basis: string | null;
    confirmed: boolean;
    settledOnlyConfirmed: boolean;
    currency: string;
    deductedExistingReserves: string | null;
    requiredFromProvidedCash: string | null;
    existingAssignmentDemand: string | null;
    proposedAssignmentDemand: string | null;
    requiredCash: string | null;
    shortfall: string | null;
    obligations: {
      id: string;
      source: string;
      symbol: string;
      currency: string | null;
      assignmentDemand: string | null;
      deductedReserve: string | null;
    }[];
    cash: string | null;
    assignmentDemand: string | null;
    buffer: string | null;
    fees: string | null;
    remaining: string | null;
  };
  orderSubmissionEnabled: boolean;
  requiresHumanApproval: boolean;
  scope: string;
};

/** Exact calculation result; unknown values retain their nullable representation. */
export type WheelContractAssessment = {
  id: string;
  kind: 'CC' | 'CSP';
  underlying: string;
  shares: bigint | null;
  strike: bigint | null;
  currency: string | null;
  deliverableVerified: boolean;
  compatibleCurrency: boolean;
  proposed: boolean;
};
