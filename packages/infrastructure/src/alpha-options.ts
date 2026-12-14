import { createHash, randomUUID } from 'node:crypto';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import {
  AlphaApiKeySchema,
  AlphaSourceSchema,
  alphaDays,
} from '../../contracts/src/alpha-source.ts';
import {
  AlphaContractSchema,
  AlphaOptionsQuerySchema,
  AlphaPageSchema,
  alphaFields,
  alphaScreen,
  matchesAlphaIdentity,
} from '../../contracts/src/alpha-options.ts';
import type { AlphaQuery, AlphaPage, AlphaContract } from '../../contracts/src/alpha-options.ts';
import { localDay } from '../../contracts/src/daily-sources.ts';
import type { ReadOnlyTransport } from './read-transport.ts';
import { envelope, reject } from './provider-values.ts';
import type { ProviderEnvelope } from './provider-values.ts';

type Source = Omit<AlphaPage, 'query' | 'matched' | 'selected' | 'rows'> & {
  list: AlphaContract[];
};
const invalid = (): never =>
  reject('UPSTREAM_SCHEMA', 'Invalid historical options data or contract identity', 502);
function pack(raw: unknown, q: AlphaQuery, access: AlphaPage['access']): Source {
  const parsed = AlphaSourceSchema.safeParse(raw);
  if (!parsed.success) return invalid();
  const records = parsed.data.data;
  const receivedAt = new Date().toISOString();
  const tradingDay = records[0]!.date;
  if (
    (q.tradingDay && q.tradingDay !== tradingDay) ||
    tradingDay > localDay(receivedAt, 'America/New_York')
  )
    return invalid();
  const identities = new Set<string>();
  const terms = new Map<string, AlphaPage['terms'][number]>();
  const missing = { iv: 0, delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0, openInterest: 0 };
  const list = records.map((row) => {
    if (row.symbol !== q.symbol || row.date !== tradingDay || identities.has(row.contractID))
      return invalid();
    identities.add(row.contractID);
    const normalized = AlphaContractSchema.safeParse({
      id: row.contractID,
      expiry: row.expiration,
      dte: alphaDays(tradingDay, row.expiration),
      side: row.type === 'call' ? 'CALL' : 'PUT',
      strike: row.strike,
      last: row.last ?? null,
      mark: row.mark ?? null,
      bid: row.bid ?? null,
      ask: row.ask ?? null,
      bidSize: row.bid_size ?? null,
      askSize: row.ask_size ?? null,
      volume: row.volume ?? null,
      openInterest: row.open_interest ?? null,
      iv: row.implied_volatility ?? null,
      delta: row.delta ?? null,
      gamma: row.gamma ?? null,
      theta: row.theta ?? null,
      vega: row.vega ?? null,
      rho: row.rho ?? null,
    });
    if (!normalized.success || !matchesAlphaIdentity(normalized.data, q.symbol, tradingDay))
      return invalid();
    const contract = normalized.data;
    const term = terms.get(contract.expiry) ?? {
      expiry: contract.expiry,
      dte: contract.dte,
      count: 0,
    };
    term.count++;
    terms.set(term.expiry, term);
    for (const field of alphaFields) if (contract[field] === null) missing[field]++;
    return contract;
  });
  const snapshot = createHash('sha256')
    .update(JSON.stringify([randomUUID(), access, tradingDay, receivedAt, list]))
    .digest('hex');
  return {
    source: 'alphavantage',
    access,
    derivation: 'SUPPLIER_REPORTED',
    subscriptionVerified: false,
    executionAuthorized: false,
    snapshot,
    tradingDay,
    receivedAt,
    quotePrecision: 'REPORT_DAY_ONLY',
    quoteAsOf: null,
    tradeAsOf: null,
    greeksAsOf: null,
    ivAsOf: null,
    oiAsOf: null,
    multiplier: null,
    priceUnit: 'PROVIDER_NATIVE_UNVERIFIED',
    metricUnit: 'PROVIDER_NATIVE_UNVERIFIED',
    oiUnit: 'CONTRACTS',
    list,
    total: list.length,
    missing,
    terms: [...terms.values()].sort((a, b) => a.dte - b.dte),
  };
}
function page(source: Source, q: AlphaQuery): ProviderEnvelope<unknown> {
  const { list, ...meta } = source;
  const parsed = AlphaPageSchema.safeParse({ ...meta, query: q, ...alphaScreen(list, q) });
  if (!parsed.success)
    return reject('INVALID_INPUT', 'Historical options page is outside this snapshot', 400);
  return envelope('alphavantage', parsed.data, {
    receivedAt: meta.receivedAt,
    mode: 'delay_unverified',
    complete: false,
    missing: [
      'quote_and_trade_times',
      'greeks_iv_oi_times',
      'metric_unit_scale',
      'contract_multiplier',
      'subscription_not_verified',
    ],
  });
}
/** One active historical chain. No refresh fallback, no page merging and no credentials in reports. */
export function createAlphaOptions(
  settings: ProviderSettings,
  transport: ReadOnlyTransport,
  key: (name: string) => string,
): (input: unknown, signal?: AbortSignal) => Promise<ProviderEnvelope<unknown>> {
  let current: { source: Source; symbol: string; requestedDay?: string; auth: string } | undefined;
  let version = 0;
  return async (input, signal) => {
    const q = AlphaOptionsQuerySchema.parse(input);
    const config = settings.alphavantage;
    if (!config) reject('UNCONFIGURED', 'Enable the historical option source first', 503);
    if (config.access === 'DEMO' && (q.symbol !== 'IBM' || q.tradingDay))
      reject('DEMO_SCOPE', 'This public example only supports the default IBM report', 403);
    const token = config.access === 'DEMO' ? 'demo' : key(config.apiKeyEnv);
    if (config.access === 'PERSONAL' && !AlphaApiKeySchema.safeParse(token).success)
      reject('UNCONFIGURED', 'Configure a valid dedicated provider reference', 503);
    const auth = createHash('sha256').update(token).digest('hex');
    const requestedDay = q.tradingDay;
    if (signal?.aborted) reject('ABORTED', 'Historical options query cancelled', 499);
    if (q.snapshot) {
      const age = current ? Date.now() - Date.parse(current.source.receivedAt) : Infinity;
      if (
        !current ||
        current.source.snapshot !== q.snapshot ||
        current.symbol !== q.symbol ||
        current.requestedDay !== requestedDay ||
        current.auth !== auth ||
        age < 0 ||
        age >= 900000
      )
        reject('SNAPSHOT_EXPIRED', 'Refresh the historical chain', 409);
      return page(current.source, q);
    }
    current = undefined;
    const ticket = ++version;
    if (requestedDay && requestedDay > localDay(new Date().toISOString(), 'America/New_York'))
      reject('INVALID_INPUT', 'Historical options require a past or current report date', 400);
    const raw = await transport.get(
      'alphavantage',
      '/query',
      {
        function: 'HISTORICAL_OPTIONS',
        symbol: q.symbol,
        ...(requestedDay ? { date: requestedDay } : {}),
        apikey: token,
      },
      {},
      signal,
    );
    const source = pack(raw, q, config.access);
    const result = page(source, q);
    if (signal?.aborted || ticket !== version)
      reject('ABORTED', 'Superseded historical option chain', 499);
    current = { symbol: q.symbol, source, requestedDay, auth };
    return result;
  };
}
