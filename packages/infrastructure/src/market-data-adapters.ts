import { createHash } from 'node:crypto';
import { earningsOffset } from '../../contracts/src/earnings-source.ts';
import { z } from 'zod';
import {
  FmpHistoryRowSchema,
  FmpNewsRowSchema,
  FmpResearchRowSchema,
  FmpQuoteRowSchema,
  OptionChainSourceSchema,
} from '../../contracts/src/market-source.ts';
import {
  EarningsCalendarQuerySchema,
  EarningsSourceRowsSchema,
} from '../../contracts/src/earnings-calendar.ts';
import { readMarketOverview } from './market-overview-adapter.ts';
import { readOptionContractPages } from './option-contract-pages.ts';
import { supplierOptionMetrics } from './option-metrics-adapter.ts';
function nativeOptionTime(value: unknown): string | null {
  return typeof value === 'string' && value ? value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2') : null;
}
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import { ReadOnlyTransport } from './read-transport.ts';
import {
  reject,
  integer,
  string,
  symbol,
  range,
  enumOf,
  decimal,
  instant,
  rows,
  upstreamObject,
  latest,
  safeUrl,
  scrub,
  envelope,
} from './provider-values.ts';
import type {
  ReadArguments,
  ReadParams,
  ProviderRow,
  ProviderEnvelope,
} from './provider-values.ts';

function sourceInstant(value: unknown): string | null {
  const result = instant(value);
  if (value != null && value !== '' && result === null)
    reject('UPSTREAM_SCHEMA', 'Quote timestamp is invalid or has no offset', 502);
  return result;
}

export function createMarketDataAdapters(
  settings: ProviderSettings,
  transport: ReadOnlyTransport,
  key: (reference: string) => string,
): MarketDataAdapters {
  const get = transport.get.bind(transport);
  const count = (args: ReadArguments): number =>
    integer(
      args.limit ?? Math.min(20, settings.limits.maxItems),
      'limit',
      1,
      settings.limits.maxItems,
    );
  const token = (value: unknown): string => string(value, 'cursor', /^[\w+=/.:~-]{1,2000}$/, 2000);
  async function fmp(
    operation: string,
    args: ReadArguments,
    signal?: AbortSignal,
  ): Promise<ProviderEnvelope> {
    if (!settings.fmp) reject('UNCONFIGURED', 'FMP market data is not configured', 503);
    const headers = { apikey: key(settings.fmp.apiKeyEnv) };
    if (operation === 'market.overview') {
      const report = await readMarketOverview(args, get, headers, signal);
      return envelope('fmp', report, {
        asOf: null,
        mode: 'delay_unverified',
        complete: report.status === 'AVAILABLE',
        missing: report.issues.map((issue) => `${issue.component}:${issue.code}`),
      });
    }
    // History endpoints select by date range; the configured cap still bounds the response.
    // Callers need not guess that deployment limit, and explicit smaller caps are honored.
    // The calendar already validates a positive requested ceiling. Apply the tighter deployment ceiling locally.
    const limit =
      operation === 'market.earnings'
        ? Math.min(settings.limits.maxItems, EarningsCalendarQuerySchema.parse(args).limit)
        : count(
            operation === 'market.history' && args.limit === undefined
              ? { ...args, limit: settings.limits.maxItems }
              : args,
          );
    let path;
    let params: ReadParams = {};
    let normalize: (value: ProviderRow[]) => ProviderRow[] = (value) => value;
    const missing = ['source_timestamp_or_feed_delay_not_guaranteed'];
    if (operation === 'market.quote') {
      path = '/quote';
      params.symbol = symbol(args.symbol);
      normalize = (value) => {
        const parsed = FmpQuoteRowSchema.array().safeParse(value);
        if (!parsed.success) reject('UPSTREAM_SCHEMA', 'Quote fields have invalid types', 502);
        return parsed.data.map((row, index) => ({
          symbol: row.symbol ?? params.symbol ?? null,
          price: decimal(row.price),
          currency: row.currency ?? null,
          volume: decimal(row.volume),
          change: decimal(row.change),
          changePercent: decimal(row.changePercentage),
          asOf: sourceInstant(row.timestamp),
          raw: scrub(value[index] ?? {}),
        }));
      };
    } else if (operation === 'market.history') {
      path = '/historical-price-eod/dividend-adjusted';
      params = { symbol: symbol(args.symbol), ...range(args, true) };
      normalize = (value) => {
        const dates = new Set<string>();
        return value
          .filter(
            (row) =>
              typeof row.date === 'string' &&
              typeof params.from === 'string' &&
              typeof params.to === 'string' &&
              row.date >= params.from &&
              row.date <= params.to,
          )
          .map((row) => {
            const date = z.iso.date().parse(row.date);
            if (dates.has(date))
              reject('UPSTREAM_SCHEMA', 'History contains duplicate session dates', 502);
            dates.add(date);
            const adjustedClose = decimal(row.adjClose);
            if (adjustedClose === null || Number(adjustedClose) <= 0)
              reject('UPSTREAM_SCHEMA', 'Dividend-adjusted history is missing adjClose', 502);
            return {
              date,
              adjustedClose,
              volume: decimal(row.volume),
              symbol: row.symbol ?? params.symbol ?? null,
            };
          })
          .sort((a, b) => a.date.localeCompare(b.date));
      };
    } else if (operation === 'market.news') {
      path = args.symbol ? '/news/stock' : '/news/stock-latest';
      params = {
        limit,
        page: integer(args.page ?? 0, 'page', 0, 1000),
        ...range(args),
        ...(args.symbol ? { symbols: symbol(args.symbol) } : {}),
      };
      normalize = (value) =>
        value.map((row) => ({
          symbol: row.symbol ?? null,
          title: row.title ?? null,
          summary: row.text ?? null,
          publisher: row.publisher ?? row.site ?? null,
          url: safeUrl(row.url),
          publishedAt: instant(row.publishedDate),
          publishedAtRaw: row.publishedDate ?? null,
        }));
    } else if (operation === 'market.profile') {
      path = '/profile';
      params.symbol = symbol(args.symbol);
    } else if (operation === 'market.financials') {
      const kind = enumOf(args.statement ?? 'income', 'statement', [
        'income',
        'balance',
        'cashflow',
        'ratios',
      ]);
      path =
        '/' +
        {
          income: 'income-statement',
          balance: 'balance-sheet-statement',
          cashflow: 'cash-flow-statement',
          ratios: 'ratios',
        }[kind];
      params = {
        symbol: symbol(args.symbol),
        period: enumOf(args.period ?? 'quarter', 'period', ['quarter', 'annual']),
        limit,
      };
    } else if (operation === 'market.analysts') {
      const kind = enumOf(args.kind ?? 'ratings', 'kind', ['ratings', 'targets', 'estimates']);
      path =
        '/' +
        {
          ratings: 'grades-consensus',
          targets: 'price-target-consensus',
          estimates: 'analyst-estimates',
        }[kind];
      params.symbol = symbol(args.symbol);
      if (kind === 'estimates') {
        params.period = enumOf(args.period ?? 'annual', 'period', ['quarter', 'annual']);
        params.limit = limit;
      }
    } else if (operation === 'market.screen') {
      const category = enumOf(args.category ?? 'active', 'category', [
        'active',
        'gainers',
        'losers',
        'filter',
      ]);
      path =
        '/' +
        {
          active: 'most-actives',
          gainers: 'biggest-gainers',
          losers: 'biggest-losers',
          filter: 'company-screener',
        }[category];
      params.limit = limit;
      if (category === 'filter') {
        for (const name of ['sector', 'industry', 'country', 'exchange'])
          if (args[name] !== undefined)
            params[name] = string(args[name], name, /^[\w .,&-]{1,80}$/, 80);
        for (const name of [
          'marketCapMoreThan',
          'marketCapLowerThan',
          'priceMoreThan',
          'priceLowerThan',
          'volumeMoreThan',
        ])
          if (args[name] !== undefined) {
            if (decimal(args[name]) === null || Number(args[name]) < 0)
              reject('INVALID_INPUT', `${name} must be nonnegative`);
            params[name] = decimal(args[name]);
          }
      }
    } else if (operation === 'market.earnings') {
      const query = EarningsCalendarQuerySchema.safeParse(args);
      if (!query.success) reject('INVALID_INPUT', 'Calendar query is invalid', 400);
      path = '/earnings-calendar';
      params = {
        from: query.data.from,
        to: query.data.to,
        page: query.data.page,
        includeReportTimes: true,
      };
    } else reject('UNSUPPORTED', 'This FMP operation is not implemented', 501);
    const rawRows = rows(await get('fmp', path, params, headers, signal));
    if (
      typeof params.symbol === 'string' &&
      rawRows.some(
        (row) =>
          row.symbol != null &&
          (typeof row.symbol !== 'string' || row.symbol.toUpperCase() !== params.symbol),
      )
    )
      reject('UPSTREAM_SCHEMA', 'Source symbol differs from requested symbol', 502);
    if (operation === 'market.quote' && rawRows.length > 1)
      reject('UPSTREAM_SCHEMA', 'Multiple responses for a single quote', 502);
    if (operation === 'market.history' && !FmpHistoryRowSchema.array().safeParse(rawRows).success)
      reject('UPSTREAM_SCHEMA', 'History contains invalid date, volume or adjusted price', 502);
    if (operation === 'market.news' && !FmpNewsRowSchema.array().safeParse(rawRows).success)
      reject('UPSTREAM_SCHEMA', 'News contains invalid source fields', 502);
    if (
      ['market.profile', 'market.screen', 'market.financials', 'market.analysts'].includes(
        operation,
      ) &&
      !FmpResearchRowSchema.array().safeParse(rawRows).success
    )
      reject('UPSTREAM_SCHEMA', 'Research fields are invalid', 502);
    if (operation === 'market.earnings') {
      if (!EarningsSourceRowsSchema.safeParse(rawRows).success)
        reject(
          'UPSTREAM_SCHEMA',
          'Calendar rows contain invalid dates, identities or amounts',
          502,
        );
      missing.push(
        'calendar_source_page_not_full_market',
        'calendar_release_timezone_unverified',
        'calendar_row_currency_unverified',
      );
    }
    const max = limit;
    let offset = 0;
    let cursor: string | null = null;
    if (operation === 'market.earnings') {
      const query = EarningsCalendarQuerySchema.parse(args);
      const digest = createHash('sha256')
        .update(JSON.stringify([query.from, query.to, query.page, rawRows]))
        .digest('hex');
      offset = earningsOffset(query.after);
      if (query.after && (query.after.split('.')[2] !== digest || offset >= rawRows.length))
        reject('CALENDAR_PAGE_CHANGED', 'Source page changed, restart at the beginning.', 409);
      if (offset + max < rawRows.length) cursor = 'ec1.' + (offset + max) + '.' + digest;
    }
    const complete =
      rawRows.length <= max && !(operation === 'market.history' && rawRows.length >= 5000);
    const normalized = normalize(rawRows.slice(offset, offset + max));
    if (!complete) missing.push('response_truncated_to_configured_limit');
    if (!normalized.length) missing.push('no_rows_returned');
    const asOf = latest(normalized.map((row) => (typeof row.asOf === 'string' ? row.asOf : null)));
    return envelope('fmp', scrub(normalized), {
      asOf,
      mode: 'delayed',
      missing,
      complete,
      ...(operation === 'market.earnings' ? { nextCursor: cursor } : {}),
      priceBasis: operation === 'market.history' ? 'split_and_dividend_adjusted_eod' : null,
      documentation: 'https://site.financialmodelingprep.com/developer/docs',
    });
  }

  async function options(args: ReadArguments, signal?: AbortSignal): Promise<ProviderEnvelope> {
    if (!settings.alpaca) reject('UNCONFIGURED', 'Alpaca option data is not configured', 503);
    const s = symbol(args.symbol);
    const limit = Math.min(count(args), 1000);
    const dates = range(args);
    const params: ReadParams = {
      feed: settings.alpaca.feed,
      limit,
      expiration_date_gte: dates.from,
      expiration_date_lte: dates.to,
    };
    if (args.right !== undefined)
      params.type = enumOf(string(args.right, 'right', /^[A-Za-z]+$/, 4).toUpperCase(), 'right', [
        'CALL',
        'PUT',
      ]).toLowerCase();
    if (args.cursor !== undefined) params.page_token = token(args.cursor);
    const raw = upstreamObject(
      await get(
        'alpaca',
        '/options/snapshots/' + encodeURIComponent(s),
        params,
        {
          'APCA-API-KEY-ID': key(settings.alpaca.keyEnv),
          'APCA-API-SECRET-KEY': key(settings.alpaca.secretEnv),
        },
        signal,
      ),
    );
    const parsed = OptionChainSourceSchema.safeParse(raw);
    if (!parsed.success)
      reject('UPSTREAM_SCHEMA', 'Option snapshot fields have invalid types', 502);
    const snapshots = parsed.data.snapshots;
    if (
      (parsed.data.feed && parsed.data.feed !== settings.alpaca.feed) ||
      Object.keys(snapshots).length > limit
    )
      reject(
        'UPSTREAM_SCHEMA',
        'Option feed or page size conflicts with the requested source',
        502,
      );
    for (const [contract, snapshot] of Object.entries(snapshots)) {
      const occ = contract.match(/^([A-Z0-9.]+)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/);
      const expiry = occ ? `20${occ[2]}-${occ[3]}-${occ[4]}` : '';
      if (
        !occ ||
        occ[1] !== s ||
        !z.iso.date().safeParse(expiry).success ||
        !Number(occ[6]) ||
        (dates.from && expiry < dates.from) ||
        (dates.to && expiry > dates.to) ||
        (params.type && params.type !== (occ[5] === 'C' ? 'call' : 'put'))
      )
        reject(
          'UPSTREAM_SCHEMA',
          'Option contract differs from requested underlying, side or expiry',
          502,
        );
      sourceInstant(snapshot.latestQuote?.t);
      sourceInstant(snapshot.latestTrade?.t);
    }
    const rawSnapshots = upstreamObject(raw.snapshots);
    const receivedAt = new Date().toISOString();
    const metadata = await readOptionContractPages(
      transport,
      settings,
      key,
      { symbol: s, ...dates, type: params.type, symbols: Object.keys(snapshots) },
      signal,
    );
    signal?.throwIfAborted();
    const data = Object.entries(snapshots)
      .slice(0, limit)
      .map(([contract, value]) => {
        const snapshot = value;
        const q = snapshot.latestQuote ?? {};
        const g = snapshot.greeks ?? {};
        const trade = snapshot.latestTrade ?? {};
        const occ = contract.match(/^([A-Z0-9.]+)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/);
        const identity = {
          contract,
          underlying: s,
          expiration: occ ? `20${occ[2]}-${occ[3]}-${occ[4]}` : null,
          right: occ ? (occ[5] === 'C' ? 'CALL' : 'PUT') : null,
          strike: occ ? String(Number(occ[6]) / 1000) : null,
        };
        const metrics = supplierOptionMetrics({
          ...identity,
          snapshot,
          metadata,
          quoteAsOf: instant(q.t),
          tradeAsOf: instant(trade.t),
          receivedAt,
          feed: settings.alpaca!.feed,
          reportedFeed: parsed.data.feed ?? null,
          quoteNativeTime: nativeOptionTime(q.t),
          tradeNativeTime: nativeOptionTime(trade.t),
        });
        return {
          ...identity,
          bid: decimal(q.bp),
          ask: decimal(q.ap),
          asOf: instant(q.t),
          last: decimal(trade.p),
          impliedVolatility: decimal(snapshot.impliedVolatility),
          greeks: Object.fromEntries(
            ['delta', 'gamma', 'theta', 'vega', 'rho'].map((name) => [name, decimal(g[name])]),
          ),
          greekUnits: 'provider_native_units_unverified',
          supplierMetrics: metrics,
          openInterest: metrics.openInterest.value,
          openInterestDate: metrics.openInterest.dataDate,
          multiplier: null,
          deliverables: null,
          volume: null,
          raw: scrub(rawSnapshots[contract] ?? null),
        };
      });
    return envelope('alpaca', data, {
      asOf: latest(data.map((item) => item.asOf)),
      mode: settings.alpaca.feed === 'indicative' ? 'delayed' : 'live',
      feed: settings.alpaca.feed,
      missing: [
        'greek_unit_verification',
        'iv_unit_and_greek_calculation_timestamp',
        'session_volume',
        ...(metadata.failure ? [metadata.failure] : []),
        'feed_subscription_not_independently_verified',
        ...(metadata.status !== 'COMPLETE' ? ['option_metadata_page_incomplete'] : []),
        ...(data.some((row) => !row.supplierMetrics.reporting?.terms?.multiplier)
          ? ['reported_multiplier_missing']
          : []),
        ...(data.some((row) => !row.supplierMetrics.reporting?.terms?.deliverables)
          ? ['reported_deliverables_missing']
          : []),
        ...(data.some((row) => row.openInterest === null)
          ? ['open_interest_missing_for_some_contracts']
          : []),
      ],
      complete: !parsed.data.next_page_token && Object.keys(snapshots).length <= limit,
      nextCursor: parsed.data.next_page_token ?? null,
      documentation: 'https://docs.alpaca.markets/us/reference/optionchain',
    });
  }

  return { fmp, options };
}

export type MarketDataAdapters = {
  fmp: (operation: string, args: ReadArguments, signal?: AbortSignal) => Promise<ProviderEnvelope>;
  options: (args: ReadArguments, signal?: AbortSignal) => Promise<ProviderEnvelope>;
};
