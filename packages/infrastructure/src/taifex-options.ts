import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  TaifexQuerySchema,
  TaifexPageSchema,
  TaifexRowSchema,
} from '../../contracts/src/taifex-options.ts';
import type {
  TaifexQuery,
  TaifexRow,
  TaifexTerm,
  TaifexPage,
} from '../../contracts/src/taifex-options.ts';
import {
  TaifexQuoteSchema,
  TaifexMetricSchema,
  TaifexQuoteIndexSchema,
  TaifexMetricIndexSchema,
  asDay,
  normalizeStrike,
  dayGap,
  optionKey,
  taifexProducts,
  taifexRoot,
  taifexPaths,
} from '../../contracts/src/taifex-sources.ts';
import { localDay } from '../../contracts/src/daily-sources.ts';
import { pageExchangeOptions } from '../../domain/src/exchange-options.ts';
import { envelope, reject, type ProviderEnvelope } from './provider-values.ts';
import type { ReadOnlyTransport } from './read-transport.ts';

type Source = Omit<TaifexPage, 'query' | 'selected' | 'matched' | 'rows'> & {
  product: TaifexQuery['product'];
  list: TaifexRow[];
};
function invalid(): never {
  return reject(
    'UPSTREAM_SCHEMA',
    'Exchange option identifiers, dates or fields are inconsistent',
    502,
  );
}
function array(input: unknown): unknown[] {
  const v = z.array(z.unknown()).min(1).max(25000).safeParse(input);
  return v.success ? v.data : invalid();
}
function field(value: string): string | null {
  return value === '-' ? null : value;
}
type Contract = z.infer<typeof TaifexMetricSchema> | z.infer<typeof TaifexQuoteSchema>;
function identity(row: Contract): Pick<TaifexRow, 'side' | 'strike' | 'series' | 'id'> {
  const side = row.CallPut === '買權' ? 'CALL' : 'PUT';
  const strike = normalizeStrike(row.StrikePrice);
  const series = row['ContractMonth(Week)'];
  if (row.Contract === 'CDO' && series.includes('F')) return invalid();
  return { side, strike, series, id: optionKey(row.Contract, series, strike, side) };
}
function deltas(
  product: TaifexQuery['product'],
  input: unknown[],
): Map<string, { expiry: string; delta: string | null }> {
  const result = new Map<string, { expiry: string; delta: string | null }>();
  const dates = new Map<string, string>();
  for (const raw of input) {
    const check = TaifexMetricIndexSchema.safeParse(raw);
    if (!check.success) return invalid();
    if (check.data.Contract !== product) continue;
    const p = TaifexMetricSchema.safeParse(raw);
    if (!p.success) return invalid();
    const { id, series, side } = identity(p.data);
    const expiry = asDay(p.data.ContractSettlementDay);
    const delta = field(p.data.Delta);
    if (
      result.has(id) ||
      !p.data.ContractSettlementDay.startsWith(series.slice(0, 6)) ||
      (dates.has(series) && dates.get(series) !== expiry) ||
      (delta !== null && (side === 'CALL' ? Number(delta) < 0 : Number(delta) > 0))
    )
      return invalid();
    dates.set(series, expiry);
    result.set(id, { expiry, delta });
  }
  return result;
}
function pack(
  product: TaifexQuery['product'],
  quotes: unknown[],
  metrics: unknown[],
  quoteReceivedAt: string,
  deltaReceivedAt: string,
): Source {
  const remaining = deltas(product, metrics);
  const metricRows = remaining.size;
  const bySeries = new Map<string, TaifexTerm>();
  const ids = new Set<string>();
  const list: TaifexRow[] = [];
  let tradingDay = '';
  let missingDelta = 0;
  for (const raw of quotes) {
    const check = TaifexQuoteIndexSchema.safeParse(raw);
    if (!check.success) return invalid();
    if (check.data.Contract !== product || check.data.TradingSession !== '一般') continue;
    const p = TaifexQuoteSchema.safeParse(raw);
    if (!p.success) return invalid();
    const row = p.data;
    const key = identity(row);
    if (ids.has(key.id)) return invalid();
    ids.add(key.id);
    const date = asDay(row.Date);
    if (tradingDay && tradingDay !== date) return invalid();
    tradingDay = date;
    const match = remaining.get(key.id);
    remaining.delete(key.id);
    const expiry = match?.expiry ?? null;
    const dte = expiry ? dayGap(date, expiry) : null;
    const delta = match?.delta ?? null;
    const bid = field(row.BestBid);
    const ask = field(row.BestAsk);
    if (bid !== null && ask !== null && comparePoints(bid, ask) > 0n) return invalid();
    const candidate = TaifexRowSchema.safeParse({
      ...key,
      expiry,
      dte,
      delta,
      bid,
      ask,
      close: field(row.Close),
      volume: field(row.Volume),
      openInterest: field(row.OpenInterest),
      halted: row.TradingHalt !== '',
    });
    if (!candidate.success) return invalid();
    list.push(candidate.data);
    const term = bySeries.get(key.series) ?? {
      series: key.series,
      expiry: null,
      dte: null,
      count: 0,
      unmapped: 0,
      missingDelta: 0,
    };
    if (!match) term.unmapped++;
    else {
      term.expiry = expiry;
      term.dte = dte;
    }
    if (delta === null) {
      term.missingDelta++;
      missingDelta++;
    }
    term.count++;
    bySeries.set(key.series, term);
  }
  if (!list.length || tradingDay > localDay(quoteReceivedAt, 'Asia/Taipei')) return invalid();
  const snapshot = createHash('sha256')
    .update(JSON.stringify([product, quoteReceivedAt, deltaReceivedAt, quotes, metrics]))
    .digest('hex');
  const terms = [...bySeries.values()].sort(
    (a, b) => (a.dte ?? 731) - (b.dte ?? 731) || a.series.localeCompare(b.series),
  );
  return {
    product,
    ...taifexProducts[product],
    snapshot,
    list,
    tradingDay,
    terms,
    quoteReceivedAt,
    deltaReceivedAt,
    right: 'PUBLIC_OGL_TW_1',
    session: 'REGULAR',
    timeZone: 'Asia/Taipei',
    quotePrecision: 'DAY',
    oiPrecision: 'REPORT_DAY_ONLY',
    priceUnit: 'POINTS',
    quantityUnit: 'CONTRACTS',
    deltaAsOf: null,
    deltaUnit: 'PROVIDER_NATIVE_UNVERIFIED',
    iv: null,
    gamma: null,
    theta: null,
    vega: null,
    quoteUrl: taifexRoot + taifexPaths.quotes,
    deltaUrl: taifexRoot + taifexPaths.deltas,
    regularRows: list.length,
    quoteRows: quotes.length,
    deltaRows: metrics.length,
    metricRows,
    missingDelta,
    unmapped: list.length - metricRows + remaining.size,
    unusedMetrics: remaining.size,
  };
}
function comparePoints(a: string, b: string): bigint {
  function fixed(s: string): bigint {
    const [base = '', decimals = ''] = s.split('.');
    return BigInt(base + decimals.padEnd(8, '0'));
  }
  return fixed(a) - fixed(b);
}
function page(source: Source, query: TaifexQuery): ProviderEnvelope<unknown> {
  const { product, list, ...meta } = source;
  if (product !== query.product) return invalid();
  const view = TaifexPageSchema.safeParse({ ...meta, query, ...pageExchangeOptions(list, query) });
  if (!view.success) return invalid();
  return envelope('taifex', view.data, {
    receivedAt: meta.deltaReceivedAt,
    mode: 'delay_unverified',
    complete: false,
    missing: ['intraday_time', 'delta_effective_time', 'iv_gamma_theta_vega'],
  });
}
/** Never mix different downloads between pages. A requested refresh retires the
 * old id even if it fails. Market access is checked by the provider on every read. */
export function createTaifexOptions(
  transport: ReadOnlyTransport,
): (input: unknown, signal?: AbortSignal) => Promise<ProviderEnvelope<unknown>> {
  let current: Source | undefined;
  let issued = 0;
  return async (input, signal) => {
    const q = TaifexQuerySchema.parse(input);
    if (q.snapshot) {
      const age = current ? Date.now() - Date.parse(current.quoteReceivedAt) : Infinity;
      if (
        !current ||
        q.product !== current.product ||
        q.snapshot !== current.snapshot ||
        age < 0 ||
        age >= 900000
      )
        return reject('SNAPSHOT_EXPIRED', 'Refresh the public options report', 409);
      return page(current, q);
    }
    current = undefined;
    const ticket = ++issued;
    const quotes = array(await transport.get('taifex', taifexPaths.quotes, {}, {}, signal));
    const quoteReceivedAt = new Date().toISOString();
    const metrics = array(await transport.get('taifex', taifexPaths.deltas, {}, {}, signal));
    const data = pack(q.product, quotes, metrics, quoteReceivedAt, new Date().toISOString());
    const view = page(data, q);
    if (signal?.aborted || ticket !== issued)
      return reject('ABORTED', 'Options request superseded or cancelled', 499);
    current = data;
    return view;
  };
}
