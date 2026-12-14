import { snapshotInstant } from './snapshot-consolidation.ts';
import {
  SCALE,
  doc,
  expiry,
  fixed,
  formatted,
  positiveInteger,
  rows,
  text,
} from './wheel-brief-values.ts';
import type { TaskAccountSnapshot, TaskDocument } from './trading-task-ports.ts';

export type ObservedDelta = {
  instrumentId: string;
  unit: 'PER_UNDERLYING_UNIT';
  source: string;
  asOf: string;
  value: string;
};
export type WheelDeltaInputs = {
  currency: string;
  legs: { instrumentId: string; unitDelta: string }[];
};
type Issue =
  'INCOMPLETE_POSITIONS' | 'SOURCE' | 'TIME' | 'IDENTITY' | 'CONTRACT' | 'OBSERVATION' | 'SCENARIO';
type Direction = 'CALL' | 'PUT' | null;
type Leg = {
  instrumentId: string;
  right: Direction;
  contracts: string | null;
  multiplier: string | null;
  unitDelta: string | null;
  shareDelta: string | null;
  source: string | null;
  asOf: string | null;
};
export type DeltaExposure = {
  basis: 'SNAPSHOT' | 'SCENARIO';
  unit: 'SHARE_EQUIVALENTS';
  accountId: string;
  snapshotId: string;
  symbol: string;
  currency: string;
  asOf: string | null;
  mode: string | null;
  source: string | null;
  stockShares: string | null;
  optionDelta: string | null;
  netDelta: string | null;
  issues: Issue[];
  legs: Leg[];
  tradingAuthority: false;
};

export function direction(value: unknown): Direction {
  if (value === 'C' || value === 'CALL') return 'CALL';
  return value === 'P' || value === 'PUT' ? 'PUT' : null;
}

function verifiedMultiplier(row: TaskDocument, asOf: string | null): bigint | null {
  const m = positiveInteger(row.multiplier);
  const expiryDate = expiry(row.expiration);
  return row.standardDeliverableVerified === true &&
    row.settlementType === 'PHYSICAL' &&
    m !== null &&
    fixed(row.deliverableShares) === m &&
    (fixed(row.strike) ?? 0n) > 0n &&
    expiryDate &&
    asOf &&
    expiryDate >= asOf.slice(0, 10)
    ? m / SCALE
    : null;
}

export function unit(value: unknown, right: Direction): bigint | null {
  const d = fixed(value);
  if (d === null || !right || d > SCALE || d < -SCALE) return null;
  if (right === 'CALL' ? d < 0n : d > 0n) return null;
  return d;
}

function identifier(raw: unknown): string | null {
  const value = text(raw);
  return value && value.trim() === value && value.length <= 160 ? value : null;
}

/** Index one immutable snapshot. Reservations, premiums and unfilled candidate legs never enter exposure. */
export function indexWheelDelta(
  snapshot: TaskAccountSnapshot,
  now: number,
  observations: ReadonlyMap<string, ObservedDelta>,
): (symbol: string, currency: string, scenario?: WheelDeltaInputs) => DeltaExposure {
  const common = new Set<Issue>();
  const time = snapshotInstant(snapshot.asOf);
  const received = snapshotInstant(snapshot.receivedAt);
  if (
    !Number.isFinite(now) ||
    time === null ||
    received === null ||
    time > received ||
    received > now
  )
    common.add('TIME');
  if (
    !text(snapshot.source) ||
    !['synthetic', 'live', 'PAPER', 'LIVE', 'LOCAL_SIM'].includes(snapshot.mode ?? '')
  )
    common.add('SOURCE');
  if (
    !snapshot.immutable ||
    snapshot.data.accountId !== snapshot.accountId ||
    !Array.isArray(snapshot.data.positions) ||
    doc(snapshot.data.coverage).positionsComplete !== true ||
    snapshot.missing?.length
  )
    common.add('INCOMPLETE_POSITIONS');

  const buckets = new Map<string, { stock: TaskDocument[]; options: TaskDocument[] }>();
  const instruments = new Set<string>();
  for (const row of rows(snapshot.data.positions)) {
    const id = identifier(row.instrumentId);
    const option = row.assetClass === 'OPT' || row.assetClass === 'OPTION';
    const symbol = identifier(option ? row.underlyingSymbol : row.symbol);
    const currency = identifier(row.currency);
    if (
      !id ||
      instruments.has(id) ||
      !symbol ||
      !currency ||
      !/^[A-Z]{3}$/.test(currency) ||
      (row.accountId !== undefined && row.accountId !== snapshot.accountId) ||
      (!option && row.assetClass !== 'STK' && row.assetClass !== 'STOCK')
    ) {
      common.add('IDENTITY');
      continue;
    }
    instruments.add(id);
    const key = JSON.stringify([symbol, currency]);
    const bucket = buckets.get(key) ?? { stock: [], options: [] };
    if (!option) bucket.stock.push(row);
    else if (fixed(row.quantity) !== 0n) bucket.options.push(row);
    buckets.set(key, bucket);
  }

  return (symbol, currency, scenario) => {
    const issues = new Set(common);
    const { stock, options } = buckets.get(JSON.stringify([symbol, currency])) ?? {
      stock: [],
      options: [],
    };
    if (!identifier(symbol) || !/^[A-Z]{3}$/.test(currency)) issues.add('IDENTITY');
    const shares =
      stock.length === 1
        ? fixed(stock[0]?.quantity)
        : stock.length === 0 && !common.size
          ? 0n
          : null;
    if (shares === null) issues.add('INCOMPLETE_POSITIONS');
    const inputs = new Map(scenario?.legs.map((leg) => [leg.instrumentId, leg.unitDelta]));
    if (
      scenario &&
      (scenario.currency !== currency ||
        !options.length ||
        inputs.size !== scenario.legs.length ||
        inputs.size !== options.length ||
        options.some((row) => !inputs.has(String(row.instrumentId))))
    )
      issues.add('SCENARIO');

    let optionDelta = 0n;
    const legs = options.map((row) => {
      const id = String(row.instrumentId);
      const right = direction(row.right);
      const raw = fixed(row.quantity);
      const contracts = raw !== null && raw % SCALE === 0n ? raw / SCALE : null;
      const multiplier = verifiedMultiplier(row, snapshot.asOf);
      if (!right || !contracts || !multiplier) issues.add('CONTRACT');
      const observed = scenario ? undefined : observations.get(id);
      const source =
        observed &&
        observed.instrumentId === id &&
        observed.unit === 'PER_UNDERLYING_UNIT' &&
        identifier(observed.source) &&
        time !== null &&
        snapshotInstant(observed.asOf) === time
          ? observed
          : null;
      const delta = unit(scenario ? inputs.get(id) : source?.value, right);
      if (delta === null) issues.add(scenario ? 'SCENARIO' : 'OBSERVATION');
      const signed =
        contracts && multiplier && delta !== null ? contracts * multiplier * delta : null;
      if (signed !== null) optionDelta += signed;
      return {
        instrumentId: id,
        right,
        contracts: contracts?.toString() ?? null,
        multiplier: multiplier?.toString() ?? null,
        unitDelta: formatted(delta),
        shareDelta: formatted(signed),
        source: source?.source ?? null,
        asOf: source?.asOf ?? null,
      };
    });
    return {
      basis: scenario ? 'SCENARIO' : 'SNAPSHOT',
      unit: 'SHARE_EQUIVALENTS',
      accountId: snapshot.accountId,
      snapshotId: snapshot.id,
      symbol,
      currency,
      asOf: snapshot.asOf,
      mode: snapshot.mode ?? null,
      source: snapshot.source,
      stockShares: formatted(shares),
      optionDelta: issues.size ? null : formatted(optionDelta),
      netDelta: !issues.size && shares !== null ? formatted(shares + optionDelta) : null,
      issues: [...issues],
      legs,
      tradingAuthority: false,
    };
  };
}
