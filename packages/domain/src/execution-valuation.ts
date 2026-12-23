import { indexExecutions } from './execution-linked-fills.ts';
import { orderAliasesDisagree } from './order-observation.ts';
import type { AccountSnapshot } from './accounts.ts';
import { inconsistentRowTime, sourceTime } from './value-account.ts';
import type { ExecutionBudgetPolicy } from './execution-budget.ts';

export type ProtectionLimits = NonNullable<ExecutionBudgetPolicy['protection']>;
export type ProtectionIssue =
  | 'NO_READ'
  | 'READ_PENDING'
  | 'READ_FAILED'
  | 'READ_CHANGED'
  | 'SOURCE'
  | 'TIME'
  | 'COVERAGE'
  | 'HOLDINGS'
  | 'OPEN_ORDERS'
  | 'LOCAL_ORDERS'
  | 'CURRENCY'
  | 'CASH'
  | 'FUNDS'
  | 'NET_VALUE'
  | 'NAV_FLOOR'
  | 'DRAWDOWN'
  | 'EXPOSURE'
  | 'BUFFER'
  | 'SHARES'
  | 'TERMS'
  | 'FEES'
  | 'PAUSED';
type Dict = Record<string, unknown>;
export function fields(row: unknown): Dict {
  return row && typeof row === 'object' && !Array.isArray(row) ? (row as Dict) : {};
}
const digits = 12;
const cent = 10n ** BigInt(digits - 2);
const unit = 100n * cent;
export const maximum = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const minimum = (a: bigint, b: bigint): bigint => (a < b ? a : b);
export const up = (n: bigint): bigint => (n < 0n ? n / cent : (n + cent - 1n) / cent);
const down = (n: bigint): bigint => (n >= 0n ? n / cent : -up(-n));
function amount(value: unknown): bigint | null {
  const s = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof s !== 'string' || !/^-?\d{1,24}(?:\.\d{1,12})?$/.test(s)) return null;
  const [w = '', f = ''] = s.split('.');
  return BigInt(w + f.padEnd(digits, '0'));
}
function integer(x: unknown): bigint | null {
  const raw = amount(x);
  return raw !== null && raw % unit === 0n ? raw / unit : null;
}
export function notional(x: unknown, quantity: bigint): bigint | null {
  const v = amount(x);
  return v !== null && v > 0n && quantity > 0n ? up(v * quantity) : null;
}
export type OptionLot = {
  symbol: string;
  strike: string;
  right: 'CALL' | 'PUT';
  expires: string;
  contracts: bigint;
  multiplier: bigint;
};
function stockSymbol(x: unknown): x is string {
  return typeof x === 'string' && /^[A-Z][A-Z0-9.-]{0,23}$/.test(x);
}
function optionLot(p: Dict, quantity: bigint, at: string): OptionLot | null {
  const right =
    p.right === 'C' || p.right === 'CALL'
      ? 'CALL'
      : p.right === 'P' || p.right === 'PUT'
        ? 'PUT'
        : null;
  const mult = integer(p.multiplier);
  const strike = amount(p.strike);
  const date =
    typeof p.expiration === 'string' && /^\d{8}$/.test(p.expiration)
      ? p.expiration.slice(0, 4) + '-' + p.expiration.slice(4, 6) + '-' + p.expiration.slice(6)
      : p.expiration;
  if (
    !right ||
    !stockSymbol(p.underlyingSymbol) ||
    mult === null ||
    mult <= 0n ||
    integer(p.deliverableShares) !== mult ||
    p.standardDeliverableVerified !== true ||
    p.settlementType !== 'PHYSICAL' ||
    strike === null ||
    strike <= 0n ||
    typeof date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    sourceTime(date + 'T00:00:00Z') === null ||
    date <= at.slice(0, 10)
  )
    return null;
  return {
    symbol: p.underlyingSymbol,
    strike: String(p.strike),
    right,
    expires: date,
    contracts: quantity,
    multiplier: mult,
  };
}
function reserved(v: unknown): boolean {
  return v != null && (!Array.isArray(v) || v.length > 0);
}
function nonzero(v: unknown): boolean {
  return v !== undefined && amount(v) !== 0n;
}
function openOrder(v: unknown): boolean {
  const o = fields(v);
  const filled = integer(o.filledQuantity);
  const total = integer(o.totalSize ?? o.quantity);
  if (
    !o.orderId ||
    orderAliasesDisagree(o) ||
    integer(o.remainingQuantity) !== 0n ||
    filled === null ||
    filled < 0n ||
    total === null ||
    total <= 0n ||
    filled > total
  )
    return true;
  if (o.status === 'Rejected' && filled !== 0n) return true;
  return o.status === 'Filled'
    ? filled !== total
    : !['Cancelled', 'Canceled', 'Rejected', 'Expired'].includes(String(o.status));
}
export type Valuation = {
  net: bigint;
  gross: bigint;
  free: bigint;
  cash: bigint;
  settled: bigint;
  available: bigint;
  count: number;
  terminal: Map<string, Dict>;
  fills: ReturnType<typeof indexExecutions>;
  stocks: Map<string, { instrument: string; shares: bigint }>;
  options: Map<string, OptionLot>;
  pledged: Map<string, bigint>;
  oldest: number;
  expires: number;
  received: number;
  checkedAt: number;
};
type Checked = { issues: ProtectionIssue[]; value: Valuation | null };
const fail = (issue: ProtectionIssue): Checked => ({ issues: [issue], value: null });
/** One USD account. Require independently dated values. The broker ledger and
 * signed positions must reconcile before an observation can move the peak. */
export function valueProtectionSnapshot(
  snapshot: AccountSnapshot,
  limits: Pick<ProtectionLimits, 'maxAgeSeconds'>,
  now: number,
): Checked {
  const synthetic = snapshot.mode === 'synthetic';
  const data = snapshot.data;
  const coverage = fields(data.coverage);
  const received = sourceTime(snapshot.receivedAt);
  if (!Number.isSafeInteger(now) || received === null || received > now) return fail('TIME');
  let oldest = received;
  const dated = (stamp: unknown): boolean => {
    const ms = sourceTime(stamp);
    if (ms === null || ms > received) return false;
    oldest = Math.min(oldest, ms);
    return true;
  };
  if (
    synthetic
      ? !dated(snapshot.asOf) || coverage.accountAtomic !== true
      : !dated(fields(data.brokerSession).observedAt)
  )
    return fail('TIME');
  if (
    coverage.positionsComplete !== true ||
    !Array.isArray(data.orders) ||
    !Array.isArray(data.cash) ||
    (synthetic && (coverage.cashComplete !== true || coverage.ordersComplete !== true)) ||
    coverage.cashComplete === false ||
    coverage.ordersComplete === false ||
    snapshot.missing.some(
      (q) =>
        ![
          'non_atomic_snapshot',
          'order_visibility_limited_to_current_brokerage_session',
          'executions_limited_to_gateway_selected_account_and_current_plus_six_previous_days',
          'fees_and_corporate_actions_not_reconstructed',
        ].includes(q),
    )
  )
    return fail('COVERAGE');
  const issues = new Set<ProtectionIssue>();
  const terminal = new Map<string, Dict>();
  for (const value of data.orders) {
    const row = fields(value);
    const id =
      typeof row.orderId === 'string' || Number.isSafeInteger(row.orderId)
        ? String(row.orderId)
        : '';
    if (!id || id.length > 160 || terminal.has(id) || openOrder(value)) issues.add('OPEN_ORDERS');
    else terminal.set(id, row);
  }
  if (reserved(data.stockReservations) || reserved(data.cashReservations)) issues.add('COVERAGE');
  if (data.cash.length !== 1 || data.cash[0]?.currency !== 'USD') return fail('CURRENCY');
  const c = data.cash[0];
  if (!dated(c.asOf) || inconsistentRowTime(c, sourceTime(c.asOf))) return fail('TIME');
  const cash = amount(c.cash);
  const settled = amount(c.settledCash);
  if (cash === null || settled === null) return fail('CASH');
  if (
    nonzero(c.otherReserved) ||
    reserved(c.deductedReserves) ||
    (c.settledAvailable != null && amount(c.settledAvailable) !== settled)
  )
    issues.add('CASH');
  const available = fields(fields(data.summary).availablefunds);
  const funds = amount(available.amount);
  if (
    funds === null ||
    available.currency !== 'USD' ||
    available.isNull === true ||
    available.isNone === true
  )
    return fail('FUNDS');
  const ft = fields(data.fundTimes).availablefunds;
  if (
    !dated(ft === undefined ? available.asOf : ft) ||
    inconsistentRowTime(available, sourceTime(ft === undefined ? available.asOf : ft))
  )
    return fail('TIME');
  let signed = cash;
  let gross = 0n;
  let putCash = 0n;
  const stocks = new Map<string, { instrument: string; shares: bigint }>();
  const options = new Map<string, OptionLot>();
  const pledged = new Map<string, bigint>();
  const seen = new Set<string>();
  let contractCutoff = Infinity;
  for (const p of data.positions) {
    const id = typeof p.instrumentId === 'string' ? p.instrumentId : '';
    const qty = integer(p.quantity);
    const value = amount(p.marketValue);
    if (
      !id ||
      id.length > 160 ||
      seen.has(id) ||
      qty === null ||
      qty === 0n ||
      value === null ||
      value === 0n ||
      value > 0n !== qty > 0n
    )
      return fail('HOLDINGS');
    seen.add(id);
    if (p.currency !== 'USD') return fail('CURRENCY');
    if (p.conid != null && String(p.conid) !== id) return fail('HOLDINGS');
    const time = p.asOf === undefined && synthetic ? snapshot.asOf : p.asOf;
    if (!dated(time) || inconsistentRowTime(p, sourceTime(time))) return fail('TIME');
    signed += value;
    if (p.assetClass === 'STK' || p.assetClass === 'STOCK' || p.assetClass === 'ETF') {
      if (qty < 0n || !stockSymbol(p.symbol) || stocks.has(p.symbol)) return fail('HOLDINGS');
      stocks.set(p.symbol, { instrument: id, shares: qty });
      gross += value;
    } else if (p.assetClass === 'OPT' || p.assetClass === 'OPTION') {
      const lot = optionLot(p, qty, new Date(received).toISOString());
      if (!lot) return fail('TERMS');
      contractCutoff = Math.min(contractCutoff, Date.parse(lot.expires + 'T00:00:00Z'));
      options.set(id, lot);
      const units = (qty < 0n ? -qty : qty) * lot.multiplier;
      const full = amount(lot.strike)! * units;
      gross += maximum(full, value < 0n ? -value : value);
      if (qty < 0n && lot.right === 'PUT') putCash += full;
      if (qty < 0n && lot.right === 'CALL')
        pledged.set(lot.symbol, (pledged.get(lot.symbol) ?? 0n) + units);
    } else return fail('HOLDINGS');
  }
  for (const [symbol, n] of pledged)
    if ((stocks.get(symbol)?.shares ?? 0n) < n) issues.add('SHARES');
  const actual = amount(c.netLiquidation);
  if (
    (!synthetic || c.netLiquidation !== undefined) &&
    (actual === null || down(actual) !== down(signed))
  )
    return fail('NET_VALUE');
  const expiry = Math.min(oldest + limits.maxAgeSeconds * 1000, contractCutoff);
  if (now >= expiry) return fail('TIME');
  const free = minimum(minimum(cash, settled) - putCash, funds);
  return {
    issues: [...issues],
    value: {
      net: down(signed),
      gross: up(gross),
      free: down(free),
      cash: down(cash),
      settled: down(settled),
      available: down(funds),
      count: seen.size,
      terminal,
      fills: indexExecutions(Array.isArray(data.executions) ? data.executions : []),
      stocks,
      options,
      pledged,
      oldest,
      expires: expiry,
      received,
      checkedAt: now,
    },
  };
}
