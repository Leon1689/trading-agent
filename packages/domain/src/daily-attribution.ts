import type { TaskAccountSnapshot, TaskDocument } from './trading-task-ports.ts';
import { snapshotDetailsMatch } from './accounts.ts';
import { exact, changeInterval, assetKind } from './asset-valuation.ts';
import { inconsistentRowTime, sourceTime } from './value-account.ts';
import { SCALE, doc, fixed, rows } from './wheel-brief-values.ts';

type Position = {
  instrumentId: string;
  assetClass: 'STOCK' | 'ETF' | 'OPTION';
  multiplier: string;
  startQuantity: string;
  startPrice: string | null;
  endPrice: string | null;
  fills: { id: string; at: string; quantity: string; price: string }[];
  incomeCents: string;
  feesCents: string;
};
type Currency = {
  currency: string;
  openingCashCents: string;
  externalFlowCents: string;
  otherNetPnlCents: string;
};
export type DailyEvidence = {
  accountId: string;
  snapshotId: string;
  sourceId: string;
  sourceDescription: string;
  sourceObservedAt: string;
  periodStartAt: string;
  periodEndAt: string;
  timeZone: string;
  rows: {
    instrumentId: string;
    symbol: string;
    currency: string;
    positionStatus: 'HELD_AT_SNAPSHOT' | 'CLOSED_DURING_PERIOD';
    netPnlCents: string | null;
  }[];
  totals: { currency: string; totalNetPnlCents: string | null }[];
  dailyDetails: {
    priceSource: string;
    activitySource: string;
    positions: Position[];
    cash: Currency[];
  };
};
type ReconciledPosition = Position & {
  symbol: string;
  currency: string;
  positionStatus: 'HELD_AT_SNAPSHOT' | 'CLOSED_DURING_PERIOD';
  endQuantity: string;
  openingValueCents: string;
  closingValueCents: string;
  tradeCashCents: string;
  netPnlCents: string;
};
type ReconciledTotal = Currency & {
  closingCashCents: string;
  positionsNetPnlCents: string;
  totalNetPnlCents: string;
  bestInstrumentId: string | null;
  worstInstrumentId: string | null;
};
type Issue =
  | 'COVERAGE'
  | 'ACCOUNT'
  | 'PERIOD'
  | 'OBSERVED_AT'
  | 'IDENTITY'
  | 'MISSING_VALUE'
  | 'PRECISION'
  | 'QUANTITY'
  | 'PRICE'
  | 'FILL_TIME'
  | 'POSITION_PNL'
  | 'CASH'
  | 'TOTAL_PNL';
type Result = { issue: Issue } | { rows: ReconciledPosition[]; totals: ReconciledTotal[] };

function inCents(value: unknown): bigint | null {
  const amount = fixed(value);
  return amount === null || amount % 1000000n !== 0n ? null : amount / 1000000n;
}
/** Exact signed quantities and unit prices. Do not guess which way a provider rounds sub-cent values. */
function valueAt(quantity: bigint, price: string | null, multiplier: bigint): bigint | null {
  if (!quantity && price === null) return 0n;
  const unit = fixed(price);
  if (unit === null || unit < 0n) return null;
  const scaled = quantity * unit * multiplier;
  return scaled % 100000000000000n === 0n ? scaled / 100000000000000n : null;
}
function reconcilePosition(
  row: DailyEvidence['rows'][number],
  item: Position,
  holding: TaskDocument | undefined,
  start: number,
  end: number,
): { issue: Issue } | ReconciledPosition {
  if (row.netPnlCents === null) return { issue: 'MISSING_VALUE' };
  const multiplier = BigInt(item.multiplier);
  const initial = fixed(item.startQuantity)!;
  const option = item.assetClass === 'OPTION';
  if ((!option && multiplier !== 1n) || (option && initial % SCALE !== 0n))
    return { issue: 'QUANTITY' };
  if (initial && item.startPrice === null) return { issue: 'MISSING_VALUE' };
  const opening = valueAt(initial, item.startPrice, multiplier);
  if (opening === null) return { issue: 'PRECISION' };
  let quantity = initial;
  let tradeCash = 0n;
  for (const fill of item.fills) {
    const at = sourceTime(fill.at);
    if (at === null || at <= start || at > end) return { issue: 'FILL_TIME' };
    const units = fixed(fill.quantity)!;
    if (option && units % SCALE !== 0n) return { issue: 'QUANTITY' };
    const amount = valueAt(units, fill.price, multiplier);
    if (amount === null) return { issue: 'PRECISION' };
    quantity += units;
    tradeCash -= amount;
  }
  if (row.positionStatus === 'HELD_AT_SNAPSHOT') {
    if (
      !holding ||
      holding.symbol !== row.symbol ||
      holding.currency !== row.currency ||
      assetKind(holding) !== item.assetClass ||
      (option && fixed(holding.multiplier) !== multiplier * SCALE)
    )
      return { issue: 'IDENTITY' };
    if (!quantity || fixed(holding.quantity) !== quantity) return { issue: 'QUANTITY' };
  } else if (holding || quantity !== 0n || !item.fills.length) return { issue: 'QUANTITY' };
  if (quantity && item.endPrice === null) return { issue: 'MISSING_VALUE' };
  const closing = valueAt(quantity, item.endPrice, multiplier);
  if (closing === null) return { issue: 'PRECISION' };
  if (holding && inCents(holding.marketValue) !== closing) return { issue: 'PRICE' };
  const net = closing - opening + tradeCash + BigInt(item.incomeCents) - BigInt(item.feesCents);
  if (net !== BigInt(row.netPnlCents)) return { issue: 'POSITION_PNL' };
  return {
    ...item,
    symbol: row.symbol,
    currency: row.currency,
    positionStatus: row.positionStatus,
    endQuantity: exact(quantity, 8),
    openingValueCents: String(opening),
    closingValueCents: String(closing),
    tradeCashCents: String(tradeCash),
    netPnlCents: row.netPnlCents,
  };
}
function reconcileCash(
  cash: Currency,
  positions: ReconciledPosition[],
  balance: TaskDocument | undefined,
  reported: string | null,
): { issue: Issue } | ReconciledTotal {
  if (reported === null) return { issue: 'MISSING_VALUE' };
  const closing = inCents(balance?.cash);
  const other = BigInt(cash.otherNetPnlCents);
  let expected = BigInt(cash.openingCashCents) + BigInt(cash.externalFlowCents) + other;
  let net = 0n;
  let best: ReconciledPosition | null = null;
  let worst: ReconciledPosition | null = null;
  for (const row of positions) {
    const pnl = BigInt(row.netPnlCents);
    expected += BigInt(row.tradeCashCents) + BigInt(row.incomeCents) - BigInt(row.feesCents);
    net += pnl;
    if (pnl > 0n && (!best || pnl > BigInt(best.netPnlCents))) best = row;
    if (pnl < 0n && (!worst || pnl < BigInt(worst.netPnlCents))) worst = row;
  }
  if (closing === null || expected !== closing) return { issue: 'CASH' };
  if (net + other !== BigInt(reported)) return { issue: 'TOTAL_PNL' };
  return {
    ...cash,
    closingCashCents: String(closing),
    positionsNetPnlCents: String(net),
    totalNetPnlCents: reported,
    bestInstrumentId: best?.instrumentId ?? null,
    worstInstrumentId: worst?.instrumentId ?? null,
  };
}

/** Only reconcile an explicit provider or human declaration. A day-over-day change alone is never PnL. */
export function reconcileDailyEvidence(
  snapshot: TaskAccountSnapshot,
  input: DailyEvidence,
  now: number,
  manual: boolean,
): Result {
  const { data, accountId } = snapshot;
  const coverage = doc(data.coverage);
  if (
    !snapshot.immutable ||
    !snapshot.source?.trim() ||
    !['live', 'synthetic'].includes(snapshot.mode ?? '') ||
    coverage.positionsComplete !== true ||
    coverage.cashComplete !== true ||
    coverage.accountAtomic !== true ||
    snapshot.missing?.length ||
    !Array.isArray(data.positions) ||
    !Array.isArray(data.cash)
  )
    return { issue: 'COVERAGE' };
  if (
    data.accountId !== accountId ||
    !snapshotDetailsMatch(accountId, data) ||
    input.accountId !== accountId ||
    input.snapshotId !== snapshot.id
  )
    return { issue: 'ACCOUNT' };
  const start = sourceTime(input.periodStartAt);
  const end = sourceTime(input.periodEndAt);
  const received = sourceTime(snapshot.receivedAt);
  const observed = sourceTime(input.sourceObservedAt);
  if (
    start === null ||
    end === null ||
    end <= start ||
    end !== sourceTime(snapshot.asOf) ||
    changeInterval(input.periodStartAt, input.periodEndAt, input.timeZone) !== 'DAY'
  )
    return { issue: 'PERIOD' };
  if (
    observed === null ||
    received === null ||
    received < end ||
    observed < end ||
    observed > now ||
    received > now ||
    !Number.isFinite(now) ||
    (!manual && observed > received)
  )
    return { issue: 'OBSERVED_AT' };
  const positions = rows(data.positions);
  const balances = rows(data.cash);
  if ([data, ...positions, ...balances].some((item) => inconsistentRowTime(item, end)))
    return { issue: 'PERIOD' };
  const holdings = new Map(positions.map((row) => [row.instrumentId, row]));
  const currencies = new Map(balances.map((row) => [row.currency, row]));
  const details = new Map(input.dailyDetails.positions.map((row) => [row.instrumentId, row]));
  const cash = new Map(input.dailyDetails.cash.map((row) => [row.currency, row]));
  if (
    holdings.size !== positions.length ||
    holdings.size !==
      input.rows.filter((row) => row.positionStatus === 'HELD_AT_SNAPSHOT').length ||
    currencies.size !== balances.length ||
    currencies.size !== input.totals.length ||
    details.size !== input.rows.length ||
    cash.size !== input.totals.length
  )
    return { issue: 'COVERAGE' };
  const items: ReconciledPosition[] = [];
  for (const row of input.rows) {
    const item = details.get(row.instrumentId);
    if (!item || !cash.has(row.currency)) return { issue: 'IDENTITY' };
    const part = reconcilePosition(row, item, holdings.get(row.instrumentId), start, end);
    if ('issue' in part) return part;
    items.push(part);
  }
  const totals: ReconciledTotal[] = [];
  for (const row of input.totals) {
    const amount = cash.get(row.currency);
    if (!amount) return { issue: 'IDENTITY' };
    const total = reconcileCash(
      amount,
      items.filter((item) => item.currency === row.currency),
      currencies.get(row.currency),
      row.totalNetPnlCents,
    );
    if ('issue' in total) return total;
    totals.push(total);
  }
  return { rows: items, totals };
}
