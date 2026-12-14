import type { OrderRecord } from './order-state.ts';
import type { WheelInput } from './wheel-analysis.ts';
import type { WheelOrderResourceLink, WheelOrderResources } from './wheel-order-resources.ts';

export type CollateralIssue =
  | 'INCOMPLETE'
  | 'IDENTITY'
  | 'CASH'
  | 'DELIVERABLE'
  | 'ORDERS'
  | 'SHARES'
  | 'TIME'
  | 'PERMISSION'
  | 'SYNTHETIC'
  | 'MISSING';
interface Instrument {
  accountId?: string;
  instrumentId: string;
  assetClass: 'STK' | 'STOCK' | 'OPT' | 'OPTION';
  currency: string;
  quantity: string;
  underlyingSymbol?: string | null;
  symbol?: string | null;
  right?: string | null;
  multiplier?: string | null;
  expiration?: string | null;
  strike?: string | null;
  standardDeliverableVerified?: boolean | null;
  settlementType?: string | null;
  deliverableShares?: string | null;
}
interface OrderObservation extends Instrument {
  orderId: string;
  clientOrderId?: string;
  side: 'BUY' | 'SELL';
  positionEffect: 'OPEN' | 'CLOSE';
  status: string;
  remainingQuantity: string;
  filledQuantity: string;
}
interface Deduction {
  obligationId: string;
  currency: string;
  amount: string;
}
interface StockHold {
  id: string;
  symbol: string;
  currency: string;
  shares: string;
  orderId?: string;
  accountId?: string;
}
interface CollateralSource {
  accountId: string;
  asOf: string;
  receivedAt: string;
  data: {
    accountId: string;
    positions: Instrument[];
    orders: OrderObservation[];
    coverage: { stockReservationsComplete?: boolean; cashReservationsComplete?: boolean };
    stockReservations?: StockHold[];
    cash: Array<{
      accountId?: string;
      currency: string;
      asOf?: string | null;
      settledCash?: string | null;
      settledAvailable?: string | null;
      otherReserved?: string | null;
      deductedReserves?: Deduction[] | null;
    }>;
  };
}
interface Obligation {
  id: string;
  strategy: 'CC' | 'CSP';
  symbol: string;
  currency: string;
  contracts: number;
  multiplier: number;
  strike: string;
  expiration: string;
  held: number;
  working: number;
}
export interface CollateralFacts {
  availableShares: string | null;
  coveredShares: string | null;
  putDemand: string | null;
  grossForPuts: string | null;
  shares: string | null;
  settledCash: string | null;
  settledAvailable: string | null;
  otherReserved: string | null;
  reserves: Deduction[] | null;
  obligations: Obligation[];
  reservations: StockHold[];
  represented: { orderId: string; resourceId: string }[];
}
export interface CollateralRequest {
  accountId: string;
  symbol: string;
  currency: string;
  strategy: 'CC' | 'CSP';
  now: number;
}
class Unresolved extends Error {
  readonly reason: CollateralIssue;
  constructor(reason: CollateralIssue) {
    super(reason);
    this.reason = reason;
  }
}
function requireFact(value: unknown, reason: CollateralIssue): asserts value {
  if (!value) throw new Unresolved(reason);
}
const scale = 1000000n;
function units(value: unknown, reason: CollateralIssue): bigint {
  const text = String(value);
  requireFact(/^-?\d{1,13}(?:\.\d{1,6})?$/.test(text), reason);
  const [whole = '', fraction = ''] = text.replace(/^-/, '').split('.');
  return (
    (text.startsWith('-') ? -1n : 1n) * (BigInt(whole) * scale + BigInt(fraction.padEnd(6, '0')))
  );
}
function display(value: bigint): string {
  const magnitude = value < 0n ? -value : value;
  const fraction = String(magnitude % scale)
    .padStart(6, '0')
    .replace(/0+$/, '');
  return (value < 0n ? '-' : '') + String(magnitude / scale) + (fraction ? '.' + fraction : '');
}
function count(value: bigint): number {
  requireFact(value > 0n && value % scale === 0n && value <= 1000000n * scale, 'DELIVERABLE');
  return Number(value / scale);
}
function unique<T>(map: Map<string, T>, id: string, value: T): void {
  requireFact(!map.has(id), 'IDENTITY');
  map.set(id, value);
}
function option(row: Instrument): boolean {
  return row.assetClass === 'OPT' || row.assetClass === 'OPTION';
}
function contract(row: Instrument): Omit<Obligation, 'contracts' | 'held' | 'working'> {
  const { underlyingSymbol, strike, right } = row;
  const multiplier = units(row.multiplier, 'DELIVERABLE');
  const expiration = (row.expiration ?? '').replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
  const instant = Date.parse(expiration + 'T00:00:00Z');
  requireFact(
    underlyingSymbol &&
      (right === 'C' || right === 'CALL' || right === 'P' || right === 'PUT') &&
      strike &&
      units(strike, 'DELIVERABLE') > 0n &&
      row.standardDeliverableVerified === true &&
      row.settlementType === 'PHYSICAL' &&
      units(row.deliverableShares, 'DELIVERABLE') === multiplier &&
      /^\d{4}-\d{2}-\d{2}$/.test(expiration) &&
      Number.isFinite(instant) &&
      new Date(instant).toISOString().slice(0, 10) === expiration,
    'DELIVERABLE',
  );
  return {
    id: row.instrumentId,
    symbol: underlyingSymbol,
    strategy: right === 'CALL' || right === 'C' ? 'CC' : 'CSP',
    currency: row.currency,
    multiplier: count(multiplier),
    strike,
    expiration,
  };
}
function addShort(
  target: Map<string, Obligation>,
  row: Instrument,
  quantity: bigint,
  kind: 'held' | 'working',
  request: CollateralRequest,
): void {
  const spec = contract(row);
  if (
    spec.strategy !== request.strategy ||
    (spec.strategy === 'CC' && spec.symbol !== request.symbol)
  )
    return;
  requireFact(spec.currency === request.currency, 'CASH');
  const prior = target.get(spec.id);
  const current = prior ?? { ...spec, contracts: 0, held: 0, working: 0 };
  requireFact(
    current.strategy === spec.strategy &&
      current.symbol === spec.symbol &&
      current.multiplier === spec.multiplier &&
      current.expiration === spec.expiration &&
      units(current.strike, 'DELIVERABLE') === units(spec.strike, 'DELIVERABLE'),
    'IDENTITY',
  );
  current[kind] += count(quantity);
  current.contracts = current.held + current.working;
  requireFact(current.contracts <= 1000000, 'DELIVERABLE');
  target.set(spec.id, current);
}
function readCash(
  request: CollateralRequest,
  source: CollateralSource,
  facts: CollateralFacts,
): void {
  const rows = source.data.cash.filter((row) => row.currency === request.currency);
  const cash = rows[0];
  requireFact(
    rows.length === 1 && cash && source.data.coverage.cashReservationsComplete === true,
    'CASH',
  );
  requireFact(!cash.asOf || Date.parse(cash.asOf) === Date.parse(source.asOf), 'TIME');
  const gross = units(cash.settledCash, 'CASH');
  const other = units(cash.otherReserved, 'CASH');
  requireFact(gross >= 0n && other >= 0n && other <= gross, 'CASH');
  facts.grossForPuts = display(gross - other);
  facts.settledCash = cash.settledCash ?? null;
  facts.otherReserved = cash.otherReserved ?? null;
  if (cash.settledAvailable == null && cash.deductedReserves == null) return;
  requireFact(cash.settledAvailable != null && cash.deductedReserves, 'CASH');
  const available = units(cash.settledAvailable, 'CASH');
  const seen = new Set<string>();
  let withheld = 0n;
  for (const row of cash.deductedReserves) {
    const obligation = facts.obligations.find((item) => item.id === row.obligationId);
    const amount = units(row.amount, 'CASH');
    requireFact(
      !seen.has(row.obligationId) &&
        obligation &&
        row.currency === request.currency &&
        amount >= 0n &&
        amount <=
          BigInt(obligation.contracts) *
            BigInt(obligation.multiplier) *
            units(obligation.strike, 'CASH'),
      'CASH',
    );
    seen.add(row.obligationId);
    withheld += amount;
  }
  requireFact(available >= 0n && available + withheld + other === gross, 'CASH');
  facts.settledAvailable = cash.settledAvailable;
  facts.reserves = cash.deductedReserves;
}

// Match stable instrument IDs across positions and orders before filtering by strategy.
// A reported partial opening fill needs a position, or a separate reconciliation.
function checkIdentities(source: CollateralSource): void {
  const identities = new Map<string, string>();
  const shortPositions = new Map<string, bigint>();
  const partialFills = new Map<string, bigint>();
  const inspect = (row: Instrument): void => {
    if (!option(row))
      requireFact(row.symbol && /^[A-Z0-9][A-Z0-9.-]{0,23}$/.test(row.symbol), 'IDENTITY');
    const spec = option(row) ? contract(row) : null;
    const key = spec
      ? JSON.stringify([
          spec.strategy,
          spec.symbol,
          spec.currency,
          spec.multiplier,
          spec.expiration,
          display(units(spec.strike, 'DELIVERABLE')),
        ])
      : JSON.stringify(['STOCK', row.symbol, row.currency]);
    const previous = identities.get(row.instrumentId);
    requireFact(!previous || previous === key, 'IDENTITY');
    identities.set(row.instrumentId, key);
  };
  for (const row of source.data.positions) {
    inspect(row);
    if (option(row)) shortPositions.set(row.instrumentId, -units(row.quantity, 'ORDERS'));
  }
  for (const row of source.data.orders) {
    if (!['Submitted', 'PreSubmitted', 'PendingCancel'].includes(row.status)) continue;
    inspect(row);
    if (!option(row) || row.side !== 'SELL' || row.positionEffect !== 'OPEN') continue;
    const filled = units(row.filledQuantity, 'ORDERS');
    if (filled <= 0n) continue;
    const known = (partialFills.get(row.instrumentId) ?? 0n) + filled;
    requireFact((shortPositions.get(row.instrumentId) ?? 0n) >= known, 'ORDERS');
    partialFills.set(row.instrumentId, known);
  }
}
function observeOrders(
  source: CollateralSource,
  request: CollateralRequest,
  options: Map<string, Obligation>,
  stocks: Map<string, StockHold>,
): { orders: Map<string, OrderObservation>; clients: Map<string, OrderObservation> } {
  const orders = new Map<string, OrderObservation>();
  const clients = new Map<string, OrderObservation>();
  for (const row of source.data.orders) {
    unique(orders, row.orderId, row);
    if (row.clientOrderId) unique(clients, row.clientOrderId, row);
    const size = units(row.quantity, 'ORDERS');
    const filled = units(row.filledQuantity, 'ORDERS');
    const left = units(row.remainingQuantity, 'ORDERS');
    const active = ['Submitted', 'PreSubmitted', 'PendingCancel'].includes(row.status);
    requireFact(
      size > 0n &&
        filled >= 0n &&
        left >= 0n &&
        filled <= size &&
        (active
          ? left > 0n && filled + left === size
          : left === 0n && (row.status !== 'Filled' || filled === size)),
      'ORDERS',
    );
    if (option(row))
      requireFact(size % scale === 0n && filled % scale === 0n && left % scale === 0n, 'ORDERS');
    if (!active) continue;
    if (row.side === 'BUY') {
      requireFact(request.strategy !== 'CSP', 'CASH');
      continue;
    }
    if (option(row)) {
      if (row.positionEffect === 'OPEN') addShort(options, row, left, 'working', request);
      continue;
    }
    requireFact(row.symbol, 'SHARES');
    if (request.strategy !== 'CC' || row.symbol !== request.symbol) continue;
    const hold = stocks.get(row.orderId);
    requireFact(
      hold &&
        hold.symbol === row.symbol &&
        hold.currency === row.currency &&
        units(hold.shares, 'SHARES') === left,
      'SHARES',
    );
  }
  for (const [orderId, hold] of stocks) {
    const order = orders.get(orderId);
    requireFact(
      order &&
        !option(order) &&
        order.side === 'SELL' &&
        units(order.remainingQuantity, 'ORDERS') === units(hold.shares, 'SHARES'),
      'SHARES',
    );
  }
  return { orders, clients };
}

function project(
  source: CollateralSource,
  request: CollateralRequest,
  local: readonly OrderRecord[],
  resources: WheelOrderResources,
): CollateralFacts {
  const { data } = source;
  requireFact(
    request.accountId === source.accountId && data.accountId === source.accountId,
    'IDENTITY',
  );
  const at = Date.parse(source.asOf);
  requireFact(
    at <= Date.parse(source.receivedAt) &&
      Date.parse(source.receivedAt) <= request.now &&
      (!resources.recheckAfter || at >= Date.parse(resources.recheckAfter)),
    'TIME',
  );
  for (const row of [
    ...data.positions,
    ...data.orders,
    ...data.cash,
    ...(data.stockReservations ?? []),
  ]) {
    requireFact(row.accountId === undefined || row.accountId === source.accountId, 'IDENTITY');
  }
  checkIdentities(source);
  const facts: CollateralFacts = {
    availableShares: null,
    coveredShares: null,
    putDemand: null,
    grossForPuts: null,
    shares: null,
    settledCash: null,
    settledAvailable: null,
    otherReserved: null,
    reserves: null,
    obligations: [],
    reservations: [],
    represented: [],
  };
  const positions = new Map<string, Instrument>();
  const options = new Map<string, Obligation>();
  for (const row of data.positions) {
    unique(positions, row.instrumentId, row);
    const quantity = units(row.quantity, 'SHARES');
    if (option(row)) {
      if (quantity < 0n) addShort(options, row, -quantity, 'held', request);
      continue;
    }
    requireFact(row.symbol, 'SHARES');
    if (request.strategy === 'CC' && row.symbol === request.symbol) {
      requireFact(
        facts.shares === null && row.currency === request.currency && quantity >= 0n,
        'SHARES',
      );
      facts.shares = row.quantity;
    }
  }
  const stocks = new Map<string, StockHold>();
  if (request.strategy === 'CC') {
    requireFact(
      facts.shares !== null &&
        data.coverage.stockReservationsComplete === true &&
        data.stockReservations,
      'SHARES',
    );
    const ids = new Set<string>();
    for (const row of data.stockReservations) {
      requireFact(
        !ids.has(row.id) && !positions.has(row.id) && units(row.shares, 'SHARES') > 0n,
        'IDENTITY',
      );
      ids.add(row.id);
      if (row.symbol !== request.symbol) continue;
      requireFact(row.currency === request.currency, 'SHARES');
      if (row.orderId) unique(stocks, row.orderId, row);
      const { accountId: _private, ...hold } = row;
      facts.reservations.push(hold);
    }
  }
  const { orders, clients } = observeOrders(source, request, options, stocks);
  facts.obligations = [...options.values()];
  requireFact(
    facts.reservations.every((row) => !options.has(row.id)),
    'IDENTITY',
  );
  if (request.strategy === 'CSP') {
    readCash(request, source, facts);
    facts.putDemand = display(
      facts.obligations.reduce(
        (sum, row) =>
          sum + BigInt(row.contracts) * BigInt(row.multiplier) * units(row.strike, 'CASH'),
        0n,
      ),
    );
  } else {
    const calls = facts.obligations.reduce(
      (sum, row) => sum + BigInt(row.contracts) * BigInt(row.multiplier) * scale,
      0n,
    );
    const reserved = facts.reservations.reduce((sum, row) => sum + units(row.shares, 'SHARES'), 0n);
    facts.coveredShares = display(calls);
    facts.availableShares = display(units(facts.shares, 'SHARES') - calls - reserved);
  }
  const byId = new Map(local.map((row) => [row.id, row]));
  const matched = new Set<string>();
  for (const item of resources.items) {
    const record = byId.get(item.orderId);
    requireFact(record && record.revision === item.orderRevision, 'ORDERS');
    const order =
      (item.brokerOrderId ? orders.get(item.brokerOrderId) : undefined) ??
      clients.get(item.clientOrderId);
    if (!order) {
      // An unobserved submission remains a separate reservation. Never net it against a held position.
      requireFact(units(record.receipt?.filledQuantity ?? 0, 'ORDERS') === 0n, 'ORDERS');
      continue;
    }
    requireFact(
      !matched.has(order.orderId) &&
        (!item.brokerOrderId || order.orderId === item.brokerOrderId) &&
        (!order.clientOrderId || order.clientOrderId === item.clientOrderId) &&
        order.side === 'SELL' &&
        record.fields.positionEffect === order.positionEffect &&
        record.fields.currency === order.currency &&
        String(record.fields.conid) === order.instrumentId &&
        units(record.fields.quantity, 'ORDERS') === units(order.quantity, 'ORDERS') &&
        units(record.receipt?.filledQuantity ?? 0, 'ORDERS') ===
          units(order.filledQuantity, 'ORDERS') &&
        units(order.remainingQuantity, 'ORDERS') > 0n,
      'ORDERS',
    );
    matched.add(order.orderId);
    if (item.kind === 'STOCK_SELL') {
      const hold = stocks.get(order.orderId);
      requireFact(
        hold &&
          hold.symbol === item.symbol &&
          units(hold.shares, 'SHARES') === units(item.quantity, 'SHARES'),
        'SHARES',
      );
      facts.represented.push({ orderId: item.orderId, resourceId: hold.id });
    } else {
      const obligation = options.get(order.instrumentId);
      requireFact(
        option(order) &&
          obligation &&
          obligation.strategy === item.kind &&
          obligation.symbol === item.symbol &&
          obligation.multiplier === item.multiplier &&
          obligation.expiration === record.fields.expiration &&
          units(obligation.strike, 'ORDERS') === units(item.strike, 'ORDERS'),
        'ORDERS',
      );
      facts.represented.push({ orderId: item.orderId, resourceId: obligation.id });
    }
  }
  return facts;
}
export function collateralFacts(
  source: CollateralSource,
  request: CollateralRequest,
  local: readonly OrderRecord[],
  resources: WheelOrderResources,
): CollateralFacts | CollateralIssue {
  try {
    return project(source, request, local, resources);
  } catch (error) {
    if (error instanceof Unresolved) return error.reason;
    throw error;
  }
}

export function checkCollateral(
  facts: CollateralFacts,
  evidence: WheelInput,
  links: readonly WheelOrderResourceLink[],
): CollateralIssue | null {
  try {
    const known = new Set([...facts.obligations, ...facts.reservations].map((row) => row.id));
    const represented = new Map(facts.represented.map((row) => [row.orderId, row.resourceId]));
    for (const link of links) {
      const matched = represented.get(link.orderId);
      requireFact(matched ? matched === link.resourceId : !known.has(link.resourceId), 'ORDERS');
    }
    for (const row of facts.obligations) {
      const held = evidence.existingObligations?.find((item) => item.id === row.id);
      requireFact(
        held &&
          held.strategy === row.strategy &&
          held.symbol === row.symbol &&
          held.currency === row.currency &&
          held.multiplier === row.multiplier &&
          held.contracts === row.contracts &&
          held.standardDeliverableVerified === true &&
          units(held.strike, 'DELIVERABLE') === units(row.strike, 'DELIVERABLE'),
        'DELIVERABLE',
      );
    }
    for (const row of facts.reservations) {
      const held = evidence.stockReservations?.find((item) => item.id === row.id);
      requireFact(
        held &&
          held.symbol === row.symbol &&
          units(held.shares, 'SHARES') === units(row.shares, 'SHARES'),
        'SHARES',
      );
    }
    if (evidence.strategy === 'CC') {
      requireFact(
        units(evidence.position?.shares, 'SHARES') === units(facts.shares, 'SHARES'),
        'SHARES',
      );
    } else {
      const cash = evidence.cash;
      const supplied = units(cash?.amount, 'CASH');
      if (cash?.basis === 'GROSS_SETTLED') {
        requireFact(
          supplied + units(facts.otherReserved, 'CASH') === units(facts.settledCash, 'CASH'),
          'CASH',
        );
      } else {
        requireFact(
          cash?.basis === 'AVAILABLE' &&
            facts.reserves &&
            supplied === units(facts.settledAvailable, 'CASH'),
          'CASH',
        );
        const claims = new Map(cash.deductedReserves?.map((row) => [row.obligationId, row]));
        requireFact(claims.size === facts.reserves.length, 'CASH');
        for (const reserve of facts.reserves) {
          const claim = claims.get(reserve.obligationId);
          requireFact(
            claim?.currency === reserve.currency &&
              units(claim.amount, 'CASH') === units(reserve.amount, 'CASH'),
            'CASH',
          );
        }
      }
    }
    return null;
  } catch (error) {
    if (error instanceof Unresolved) return error.reason;
    throw error;
  }
}
