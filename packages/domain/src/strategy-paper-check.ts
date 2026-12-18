import { executionFamily } from './recent-fills.ts';
import type { AccountDocument } from './accounts.ts';

interface Trade {
  executionId?: string;
  symbol: string;
  unit: string;
  quantity: number;
  date: string;
  priceCents?: number;
  feeCents?: number;
}
type Instrument =
  | { symbol: string; assetClass: 'STOCK' | 'ETF' }
  | {
      symbol: string;
      assetClass: 'OPTION';
      underlying: string;
      right: 'CALL' | 'PUT';
      strike: string;
      expiration: string;
      multiplier: number;
    };
type Reason =
  | 'MISSING'
  | 'AMBIGUOUS'
  | 'INCOMPLETE'
  | 'INSTRUMENT'
  | 'DATE'
  | 'SIDE'
  | 'QUANTITY'
  | 'PRICE'
  | 'COMMISSION'
  | 'CURRENCY';

// Exact decimal comparison. Never round sub-cent fees or quantities to a match.
function same(value: unknown, units: number | undefined, decimals: number): boolean | null {
  if (
    units === undefined ||
    !Number.isFinite(units) ||
    Math.abs(units) > Number.MAX_SAFE_INTEGER ||
    (typeof value !== 'string' && typeof value !== 'number') ||
    !/^\d{1,30}(?:\.\d{1,30})?$/.test(String(value))
  )
    return null;
  const [whole = '', fraction = ''] = String(value).split('.');
  const [base = '', exponent = '0'] = String(units).split('e');
  const [int = '', frac = ''] = base.split('.');
  const scale = decimals + frac.length - Number(exponent);
  const power = scale - fraction.length;
  return (
    BigInt(whole + fraction) * 10n ** BigInt(Math.max(power, 0)) ===
    BigInt(int + frac) * 10n ** BigInt(Math.max(-power, 0))
  );
}
function asset(
  trade: Trade,
  instrument: Instrument,
  row: AccountDocument,
  raw: AccountDocument,
): Reason | null {
  const klass = raw.sec_type ?? raw.secType;
  if (typeof klass !== 'string' || typeof row.symbol !== 'string' || !row.symbol)
    return 'INCOMPLETE';
  if (
    [raw.secType, raw.sec_type].some((x) => x != null && x !== klass) ||
    [raw.conid, raw.conidEx].some((x) => x != null && String(x) !== row.instrumentId)
  )
    return 'INSTRUMENT';
  if (typeof row.instrumentId !== 'string' || !/^[1-9]\d{0,15}$/.test(row.instrumentId))
    return 'INCOMPLETE';
  if (instrument.assetClass !== 'OPTION') {
    return klass === 'STK' &&
      trade.unit === 'SHARES' &&
      row.symbol === trade.symbol &&
      [raw.ticker, raw.symbol].every((x) => x == null || x === trade.symbol)
      ? null
      : 'INSTRUMENT';
  }
  if (klass !== 'OPT' || trade.unit !== 'CONTRACTS' || !Number.isInteger(trade.quantity))
    return 'INSTRUMENT';
  // An underlying alone does not identify a particular option. Only compare unadjusted
  // standard contracts when the broker supplies both a full OCC symbol and the multiplier.
  if (
    instrument.multiplier !== 100 ||
    !/^[A-Z]{1,6}$/.test(instrument.underlying) ||
    !/^20\d\d-/.test(instrument.expiration)
  )
    return 'INCOMPLETE';
  const strike = BigInt(instrument.strike.replace('.', '')) * 10n;
  if (strike > 99999999n) return 'INCOMPLETE';
  const occ =
    instrument.underlying +
    instrument.expiration.slice(2).replaceAll('-', '') +
    instrument.right[0] +
    String(strike).padStart(8, '0');
  const symbols = [row.symbol, raw.symbol, raw.ticker, raw.local_symbol, raw.localSymbol].filter(
    (x) => x != null && x !== instrument.underlying,
  );
  const multiplier = same(raw.multiplier, instrument.multiplier, 0);
  if (!symbols.length || multiplier === null) return 'INCOMPLETE';
  if (
    !multiplier ||
    symbols.some(
      (x) =>
        typeof x !== 'string' ||
        !/^[A-Z]{1,6} {0,5}\d{6}[CP]\d{8}$/.test(x) ||
        x.replaceAll(' ', '') !== occ,
    )
  )
    return 'INSTRUMENT';
  return null;
}
function reason(
  t: Trade,
  instrument: Instrument | undefined,
  row: AccountDocument,
  currency: string,
  receivedAt: number,
): Reason | null {
  const raw = row.raw;
  if (!instrument || raw == null || Array.isArray(raw) || typeof raw !== 'object')
    return 'INCOMPLETE';
  if (raw.execution_id != null && raw.execution_id !== row.executionId) return 'AMBIGUOUS';
  if (
    typeof row.asOf !== 'string' ||
    !Number.isFinite(Date.parse(row.asOf)) ||
    !/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(row.asOf) ||
    Date.parse(row.asOf) > receivedAt ||
    new Date(row.asOf).toISOString().slice(0, 10) !== row.asOf.slice(0, 10)
  )
    return 'INCOMPLETE';
  if (row.asOf.slice(0, 10) !== t.date) return 'DATE';
  if (typeof row.currency !== 'string' || !row.currency) return 'INCOMPLETE';
  if (
    row.currency !== currency ||
    [raw.currency, raw.cashCcy, raw.commission_currency, raw.commissionCurrency].some(
      (x) => x != null && x !== currency,
    )
  )
    return 'CURRENCY';
  const identity = asset(t, instrument, row, raw);
  if (identity) return identity;
  const side = row.side;
  if (typeof side !== 'string' || !['B', 'BUY', 'BOT', 'S', 'SELL', 'SLD'].includes(side))
    return 'INCOMPLETE';
  if (
    ['B', 'BUY', 'BOT'].includes(side) !== t.quantity > 0 ||
    (raw.side != null && raw.side !== side)
  )
    return 'SIDE';
  for (const [field, alias, value, precision, label] of [
    ['quantity', 'size', Math.abs(t.quantity), 0, 'QUANTITY'],
    ['price', 'price', t.priceCents, 2, 'PRICE'],
    ['commission', 'commission', t.feeCents, 2, 'COMMISSION'],
  ] as const) {
    const match = same(row[field], value, precision);
    if (match === null) return 'INCOMPLETE';
    if (!match || (raw[alias] != null && same(raw[alias], value, precision) !== true)) return label;
  }
  return null;
}

/** Look up only IDs from the strategy. The portfolio can contain unrelated executions. */
export function checkStrategyTrades(
  trades: readonly Trade[],
  instruments: readonly Instrument[],
  rows: readonly AccountDocument[],
  currency: string,
  receivedAt: number,
): {
  total: number;
  matched: number;
  missing: number;
  different: number;
  ambiguous: number;
  incomplete: number;
  exceptions: { executionId: string; reason: Reason }[];
} {
  const bySymbol = new Map(instruments.map((i) => [i.symbol, i]));
  const index = new Map<string, AccountDocument | null>();
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const trade of trades) {
    const key = executionFamily(trade.executionId);
    if (!key) continue;
    if (seen.has(key)) repeated.add(key);
    seen.add(key);
  }
  for (const row of rows) {
    const key = executionFamily(row.executionId);
    if (key) index.set(key, index.has(key) ? null : row);
  }
  const tally = {
    total: trades.length,
    matched: 0,
    missing: 0,
    different: 0,
    incomplete: 0,
    ambiguous: 0,
  };
  const exceptions: { executionId: string; reason: Reason }[] = [];
  for (const trade of trades) {
    const id = trade.executionId;
    if (!id) throw new Error('Missing settlement execution');
    const key = executionFamily(id);
    const row = key ? index.get(key) : null;
    let issue: Reason | null;
    if (!key) issue = 'INCOMPLETE';
    else if (row === null || repeated.has(key)) issue = 'AMBIGUOUS';
    else if (!row) issue = 'MISSING';
    else if (row.executionId !== id) issue = 'AMBIGUOUS';
    else issue = reason(trade, bySymbol.get(trade.symbol), row, currency, receivedAt);
    if (!issue) {
      tally.matched++;
      continue;
    }
    if (issue === 'INCOMPLETE') tally.incomplete++;
    else if (issue === 'AMBIGUOUS') tally.ambiguous++;
    else if (issue === 'MISSING') tally.missing++;
    else tally.different++;
    if (exceptions.length < 20) exceptions.push({ executionId: id, reason: issue });
  }
  return { ...tally, exceptions };
}
