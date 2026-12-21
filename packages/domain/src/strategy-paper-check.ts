import { sourceTime } from './value-account.ts';
import { contracts, refs, text } from './order-observation.ts';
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
  | 'OTHER_STRATEGY_VERSION'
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
export function standardOptionSymbol(
  instrument: Extract<Instrument, { assetClass: 'OPTION' }>,
): string | null {
  if (
    instrument.multiplier !== 100 ||
    !/^[A-Z]{1,6}$/.test(instrument.underlying) ||
    !/^20\d\d-/.test(instrument.expiration)
  )
    return null;
  const strike = BigInt(instrument.strike.replace('.', '')) * 10n;
  if (strike > 99999999n) return null;
  return (
    instrument.underlying +
    instrument.expiration.slice(2).replaceAll('-', '') +
    instrument.right[0] +
    String(strike).padStart(8, '0')
  );
}

// An OCC symbol cannot override contradictory fields in the same observation.
function optionTerms(
  value: AccountDocument,
  instrument: Extract<Instrument, { assetClass: 'OPTION' }>,
): boolean {
  const { right, expiration, strike, underlying } = instrument;
  return (
    (value.underlyingSymbol == null || value.underlyingSymbol === underlying) &&
    (value.standardDeliverableVerified == null || value.standardDeliverableVerified === true) &&
    (value.strike == null || same(value.strike, Number(strike.replace('.', '')), 2) === true) &&
    [value.right, value.putOrCall].every((x) => x == null || x === right || x === right[0]) &&
    [value.expiration, value.expiry].every(
      (x) => x == null || x === expiration || text(x) === expiration.replaceAll('-', ''),
    )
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
    [row.secType, row.sec_type, raw.secType, raw.sec_type].some((x) => x != null && x !== klass) ||
    [...contracts(row), ...contracts(raw)].some((x) => x != null && text(x) !== row.instrumentId)
  )
    return 'INSTRUMENT';
  if (typeof row.instrumentId !== 'string' || !/^[1-9]\d{0,15}$/.test(row.instrumentId))
    return 'INCOMPLETE';
  if (instrument.assetClass !== 'OPTION') {
    return klass === 'STK' &&
      trade.unit === 'SHARES' &&
      row.symbol === trade.symbol &&
      [row.ticker, raw.ticker, raw.symbol].every((x) => x == null || x === trade.symbol) &&
      [row.multiplier, raw.multiplier].every((x) => x == null || same(x, 1, 0) === true)
      ? null
      : 'INSTRUMENT';
  }
  if (klass !== 'OPT' || trade.unit !== 'CONTRACTS' || !Number.isInteger(trade.quantity))
    return 'INSTRUMENT';
  // An underlying alone does not identify a particular option. Only compare unadjusted
  // standard contracts when the broker supplies both a full OCC symbol and the multiplier.
  const occ = standardOptionSymbol(instrument);
  if (!occ) return 'INCOMPLETE';
  const symbols = [
    row.symbol,
    row.ticker,
    row.local_symbol,
    row.localSymbol,
    row.contract_description_1,
    raw.symbol,
    raw.ticker,
    raw.local_symbol,
    raw.localSymbol,
    raw.contract_description_1,
  ].filter((x) => x != null && x !== instrument.underlying);
  const multiplier = same(raw.multiplier, instrument.multiplier, 0);
  if (!symbols.length || multiplier === null) return 'INCOMPLETE';
  if (
    !multiplier ||
    (row.multiplier != null && same(row.multiplier, instrument.multiplier, 0) !== true) ||
    !optionTerms(row, instrument) ||
    !optionTerms(raw, instrument) ||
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
function sideOf(value: unknown): 'BUY' | 'SELL' | null {
  if (value === 'B' || value === 'BUY' || value === 'BOT') return 'BUY';
  if (value === 'S' || value === 'SELL' || value === 'SLD') return 'SELL';
  return null;
}

// The formatted IBKR time has second resolution. The epoch retains the finer observation.
function executionTime(value: unknown, raw: AccountDocument, receivedAt: number): Reason | null {
  const observed = sourceTime(value);
  if (
    typeof value !== 'string' ||
    !value.endsWith('Z') ||
    observed === null ||
    !Number.isFinite(receivedAt) ||
    observed > receivedAt
  )
    return 'INCOMPLETE';
  if (raw.trade_time_r != null) {
    const epoch = raw.trade_time_r;
    if (typeof epoch !== 'number' || !Number.isSafeInteger(epoch) || epoch < 0 || epoch >= 1e14)
      return 'INCOMPLETE';
    if ((epoch < 1e11 ? epoch * 1000 : epoch) !== observed) return 'DATE';
  }
  if (raw.trade_time != null) {
    const shortTime = raw.trade_time;
    if (typeof shortTime !== 'string' || !/^\d{8}-\d\d:\d\d:\d\d$/.test(shortTime))
      return 'INCOMPLETE';
    const stamp =
      shortTime.slice(0, 4) +
      '-' +
      shortTime.slice(4, 6) +
      '-' +
      shortTime.slice(6, 8) +
      'T' +
      shortTime.slice(9) +
      'Z';
    const seconds = sourceTime(stamp);
    if (seconds === null) return 'INCOMPLETE';
    if (seconds !== Math.floor(observed / 1000) * 1000) return 'DATE';
  }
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
  if (typeof row.asOf !== 'string') return 'INCOMPLETE';
  const issue =
    executionTime(row.asOf, raw, receivedAt) ??
    (row.trade_time != null || row.trade_time_r != null
      ? executionTime(row.asOf, row, receivedAt)
      : null);
  if (issue) return issue;
  if (row.asOf.slice(0, 10) !== t.date) return 'DATE';
  if (typeof row.currency !== 'string' || !row.currency) return 'INCOMPLETE';
  if (
    row.currency !== currency ||
    [
      row.cashCcy,
      row.commission_currency,
      row.commissionCurrency,
      raw.currency,
      raw.cashCcy,
      raw.commission_currency,
      raw.commissionCurrency,
    ].some((x) => x != null && x !== currency)
  )
    return 'CURRENCY';
  const identity = asset(t, instrument, row, raw);
  if (identity) return identity;
  const side = sideOf(row.side);
  if (!side || !t.quantity) return 'INCOMPLETE';
  if ((side === 'BUY') !== t.quantity > 0 || (raw.side != null && sideOf(raw.side) !== side))
    return 'SIDE';
  for (const [field, alias, value, precision, label] of [
    ['quantity', 'size', Math.abs(t.quantity), 0, 'QUANTITY'],
    ['price', 'price', t.priceCents, 2, 'PRICE'],
    ['commission', 'commission', t.feeCents, 2, 'COMMISSION'],
  ] as const) {
    const match = same(row[field], value, precision);
    if (match === null) return 'INCOMPLETE';
    if (
      !match ||
      [row[alias], raw[alias], raw[field]].some(
        (x) => x != null && same(x, value, precision) !== true,
      )
    )
      return label;
  }
  return null;
}

export interface ExecutionCapture {
  rows: readonly AccountDocument[];
  receivedAt: number;
}
interface Observation {
  row: AccountDocument;
  receivedAt: number;
  latest: boolean;
}
function indexObservations(
  captures: readonly ExecutionCapture[],
  wanted: ReadonlySet<string>,
): Map<string, Observation[] | null> {
  const index = new Map<string, Observation[] | null>();
  for (const [i, capture] of captures.entries()) {
    const seen = new Set<string>();
    for (const row of capture.rows) {
      const raw = row.raw && typeof row.raw === 'object' && !Array.isArray(row.raw) ? row.raw : {};
      const ids = [row.executionId, row.execution_id, raw.execution_id, raw.executionId].filter(
        (v) => v != null,
      );
      const conflict = ids.some((id) => id !== row.executionId);
      // A conflicting alias can implicate more than one requested execution.
      const keys = new Set(ids.map(executionFamily));
      for (const key of keys) {
        if (!key || !wanted.has(key)) continue;
        const matches = index.get(key);
        if (conflict || matches === null || seen.has(key)) {
          index.set(key, null);
          continue;
        }
        seen.add(key);
        const entry = { row, receivedAt: capture.receivedAt, latest: i === 0 };
        if (matches) matches.push(entry);
        else index.set(key, [entry]);
      }
    }
  }
  return index;
}
function compareObservations(
  trade: Trade,
  instrument: Instrument | undefined,
  observations: readonly Observation[],
  currency: string,
): Reason | null {
  const first = observations[0];
  if (!first) return 'MISSING';
  const reference = first.row;
  const issue = reason(trade, instrument, reference, currency, first.receivedAt);
  // Broker order IDs and client references use different namespaces. Either
  // may be absent, but neither may change for a particular execution.
  const brokerIds = new Set<string>();
  const orderReferences = new Set<string>();
  for (const [index, { row, receivedAt }] of observations.entries()) {
    const raw = row.raw && typeof row.raw === 'object' && !Array.isArray(row.raw) ? row.raw : {};
    for (const source of [row, raw]) {
      for (const id of [source.orderId, source.order_id]) {
        if (id == null) continue;
        const key = text(id);
        if (!key || !/^\d{1,30}$/.test(key)) return 'INCOMPLETE';
        brokerIds.add(key);
      }
      for (const ref of refs(source)) {
        if (ref == null || ref === '') continue;
        if (typeof ref !== 'string' || ref.trim() !== ref) return 'INCOMPLETE';
        orderReferences.add(ref);
      }
    }
    if (
      brokerIds.size > 1 ||
      orderReferences.size > 1 ||
      row.executionId !== trade.executionId ||
      row.instrumentId !== reference.instrumentId ||
      sourceTime(row.asOf) !== sourceTime(reference.asOf) ||
      (index !== 0 && reason(trade, instrument, row, currency, receivedAt) !== issue)
    )
      return 'AMBIGUOUS';
  }
  return issue;
}

interface PaperTally {
  total: number;
  matched: number;
  missing: number;
  different: number;
  incomplete: number;
  ambiguous: number;
  exceptions: { executionId: string; reason: Reason }[];
}
/** Compare each imported execution once. No funds, positions or returns are derived from snapshots. */
export function checkStrategyHistory(
  trades: readonly Trade[],
  instruments: readonly Instrument[],
  captures: readonly ExecutionCapture[],
  currency: string,
  otherClaims: Iterable<string> = [],
): { result: PaperTally; onlyEarlier: number } {
  const bySymbol = new Map(instruments.map((i) => [i.symbol, i]));
  const wanted = new Set<string>();
  const repeated = new Set<string>();
  for (const trade of trades) {
    const key = executionFamily(trade.executionId);
    if (!key) continue;
    if (wanted.has(key)) repeated.add(key);
    wanted.add(key);
  }
  const shared = new Set<string>();
  for (const id of otherClaims) {
    const key = executionFamily(id);
    if (key && wanted.has(key)) shared.add(key);
  }
  const index = indexObservations(captures, wanted);
  const tally = {
    total: trades.length,
    matched: 0,
    missing: 0,
    different: 0,
    incomplete: 0,
    ambiguous: 0,
  };
  let onlyEarlier = 0;
  const exceptions: { executionId: string; reason: Reason }[] = [];
  for (const trade of trades) {
    const id = trade.executionId;
    if (!id) throw new Error('Missing settlement execution');
    const key = executionFamily(id);
    const rows = key ? index.get(key) : null;
    let issue: Reason | null;
    if (!key) issue = 'INCOMPLETE';
    else if (shared.has(key)) issue = 'OTHER_STRATEGY_VERSION';
    else if (rows === null || repeated.has(key)) issue = 'AMBIGUOUS';
    else if (!rows) issue = 'MISSING';
    else issue = compareObservations(trade, bySymbol.get(trade.symbol), rows, currency);
    if (!issue) {
      tally.matched++;
      if (!rows?.[0]?.latest) onlyEarlier++;
      continue;
    }
    if (issue === 'INCOMPLETE') tally.incomplete++;
    else if (issue === 'AMBIGUOUS' || issue === 'OTHER_STRATEGY_VERSION') tally.ambiguous++;
    else if (issue === 'MISSING') tally.missing++;
    else tally.different++;
    if (exceptions.length < 20) exceptions.push({ executionId: id, reason: issue });
  }
  return { result: { ...tally, exceptions }, onlyEarlier };
}
export function checkStrategyTrades(
  trades: readonly Trade[],
  instruments: readonly Instrument[],
  rows: readonly AccountDocument[],
  currency: string,
  receivedAt: number,
): PaperTally {
  return checkStrategyHistory(trades, instruments, [{ rows, receivedAt }], currency).result;
}
