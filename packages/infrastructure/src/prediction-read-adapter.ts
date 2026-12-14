import { predictionSettlement } from './prediction-settlement.ts';
import { impliedPercent } from '../../contracts/src/prediction-rules.ts';
import type { PredictionSettlement } from '../../contracts/src/prediction-rules.ts';
import { parseWireJson } from '../../contracts/src/wire-json.ts';
import { z } from 'zod';
import { predictionPriceDifference } from '../../domain/src/prediction-depth.ts';
import { predictionActivity } from './prediction-activity.ts';
import { enrichKalshiActivity } from './kalshi-activity-window.ts';
import { enrichPolymarketTradeActivity } from './polymarket-trade-window.ts';
import { enrichPolymarketActivity } from './prediction-price-history.ts';
import type { PredictionActivity } from '../../contracts/src/prediction-activity.ts';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import type { ProviderJson } from '../../contracts/src/read-transport.ts';
import { ReadOnlyTransport } from './read-transport.ts';
import { kalshiDepth, polymarketDepth } from './prediction-depth.ts';
import {
  reject,
  integer,
  string,
  enumOf,
  decimal,
  probability,
  instant,
  rows,
  upstreamObject,
  latest,
  scrub,
  envelope,
} from './provider-values.ts';
import type {
  ReadArguments,
  ReadParams,
  ProviderRow,
  ProviderEnvelope,
} from './provider-values.ts';

type PredictionMarket = {
  activity: PredictionActivity | null;
  settlement?: PredictionSettlement;
  id: string | null;
  platform: 'kalshi' | 'polymarket';
  eventId?: string | null;
  conditionId?: string | null;
  title: string | null;
  status: string | null;
  outcomes: Array<{
    label: string;
    tokenId?: string | null;
    priceImpliedPercent?: string | null;
    price: string | null;
    bid: string | null;
    ask: string | null;
  }>;
  priceChange24h: string | null;
  spread: string | null;
  volume: string | null;
  volume24h: string | null;
  asOf: string | null;
  metadataUpdatedAt: string | null;
  closesAt: string | null;
  rules: string | null;
  url: string | null;
  raw: ProviderJson;
};
function sourceText(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  const parsed = z.string().safeParse(value);
  if (!parsed.success) reject('UPSTREAM_SCHEMA', `Prediction ${field} is not text`, 502);
  return parsed.data;
}
function decodeArray(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return parseWireJson(value);
  } catch {
    return reject('UPSTREAM_SCHEMA', 'Prediction outcome arrays are invalid', 502);
  }
}
function marketId(platform: string, value: unknown): string {
  return string(
    value,
    'market id',
    platform === 'polymarket' ? /^\d{1,30}$/ : /^[A-Z0-9_.-]{1,200}$/,
  );
}
/** Prediction research only. No wallet, signing, betting or account-changing ports. */
export function createPredictionReadAdapter(
  settings: ProviderSettings,
  transport: ReadOnlyTransport,
  options: { now?: () => number } = {},
): {
  predict: (
    operation: string,
    args: ReadArguments,
    signal?: AbortSignal,
  ) => Promise<ProviderEnvelope<unknown>>;
} {
  const get = transport.get.bind(transport);
  const count = (args: ReadArguments): number =>
    integer(
      args.limit ?? Math.min(20, settings.limits.maxItems),
      'limit',
      1,
      settings.limits.maxItems,
    );
  const token = (value: unknown): string => string(value, 'cursor', /^[\w+=/.:~-]{1,2000}$/, 2000);
  function normalizeKalshi(row: ProviderRow): PredictionMarket {
    const bid = probability(row.yes_bid_dollars);
    const ask = probability(row.yes_ask_dollars);
    const yesSubtitle = sourceText(row.yes_sub_title, 'yes_sub_title');
    const noSubtitle = sourceText(row.no_sub_title, 'no_sub_title');
    return {
      activity:
        typeof row.ticker === 'string' && row.ticker
          ? predictionActivity('kalshi', row.ticker, row)
          : null,
      id: sourceText(row.ticker, 'ticker'),
      eventId: sourceText(row.event_ticker, 'event_ticker'),
      platform: 'kalshi',
      title: sourceText(row.title, 'title'),
      status: sourceText(row.status, 'status'),
      outcomes: [
        {
          label: yesSubtitle ? `Yes · ${yesSubtitle}` : 'Yes',
          price: probability(row.last_price_dollars),
          bid,
          ask,
        },
        {
          label: noSubtitle ? `No · ${noSubtitle}` : 'No',
          price: null,
          bid: probability(row.no_bid_dollars),
          ask: probability(row.no_ask_dollars),
        },
      ],
      priceChange24h: null,
      spread: bid !== null && ask !== null ? predictionPriceDifference(ask, bid) : null,
      volume: decimal(row.volume_fp),
      volume24h: decimal(row.volume_24h_fp),
      asOf: null,
      metadataUpdatedAt: instant(row.updated_time),
      closesAt: instant(row.close_time),
      rules:
        [
          sourceText(row.rules_primary, 'rules_primary'),
          sourceText(row.rules_secondary, 'rules_secondary'),
        ]
          .filter(Boolean)
          .join('\n') || null,
      url: row.ticker
        ? `https://external-api.kalshi.com/trade-api/v2/markets/${encodeURIComponent(sourceText(row.ticker, 'ticker') ?? '')}`
        : null,
      raw: scrub(row),
    };
  }
  function normalizePolymarket(row: ProviderRow): PredictionMarket {
    if (
      row.id !== undefined &&
      row.id !== null &&
      !z
        .union([z.string().regex(/^\d{1,30}$/), z.number().int().nonnegative().safe()])
        .safeParse(row.id).success
    )
      reject('UPSTREAM_SCHEMA', 'Prediction market identifier is invalid', 502);
    const labelsResult = z
      .array(z.union([z.string(), z.number().finite()]))
      .max(10000)
      .safeParse(decodeArray(row.outcomes));
    const pricesResult = z
      .array(z.union([z.string(), z.number().finite(), z.null()]))
      .max(10000)
      .safeParse(decodeArray(row.outcomePrices));
    if (
      !labelsResult.success ||
      !pricesResult.success ||
      labelsResult.data.length !== pricesResult.data.length
    )
      reject('UPSTREAM_SCHEMA', 'Prediction outcome prices do not match outcomes', 502);
    const labels = labelsResult.data;
    const prices = pricesResult.data;
    const tokenIds: unknown = decodeArray(row.clobTokenIds);
    return {
      activity:
        row.id === undefined || row.id === null
          ? null
          : predictionActivity('polymarket', String(row.id), row),
      id: String(row.id ?? ''),
      platform: 'polymarket',
      title: sourceText(row.question, 'question'),
      status: row.closed === true ? 'closed' : row.active === true ? 'active' : 'unknown',
      conditionId: sourceText(row.conditionId, 'conditionId'),
      priceChange24h: decimal(row.oneDayPriceChange),
      outcomes: labels.map((label, index) => ({
        label: String(label),
        tokenId:
          Array.isArray(tokenIds) &&
          tokenIds.length === labels.length &&
          typeof tokenIds[index] === 'string'
            ? tokenIds[index]
            : null,
        price: probability(prices[index]),
        bid: null,
        ask: null,
      })),
      spread: decimal(row.spread),
      volume: decimal(row.volumeNum ?? row.volume),
      volume24h: decimal(row.volume24hr),
      asOf: null,
      metadataUpdatedAt: instant(row.updatedAt),
      closesAt: instant(row.endDate),
      rules: sourceText(row.description, 'description'),
      url:
        row.id === undefined
          ? null
          : `https://gamma-api.polymarket.com/markets/${encodeURIComponent(String(row.id))}`,
      raw: scrub(row),
    };
  }
  async function predict(
    operation: string,
    args: ReadArguments,
    signal?: AbortSignal,
  ): Promise<ProviderEnvelope<unknown>> {
    if (!settings.predict?.enabled)
      reject('UNCONFIGURED', 'Public prediction-market research is not enabled', 503);
    const platform = enumOf(args.platform, 'platform', ['kalshi', 'polymarket']);
    const limit = count(args);
    if (operation === 'predict.orderbook') {
      const index = integer(args.outcomeIndex, 'outcomeIndex', 0, 100);
      const detail = await readMarkets(
        'predict.detail',
        { platform, id: args.id },
        platform,
        limit,
        signal,
      );
      const market = detail.data[0];
      const outcome = market?.outcomes[index];
      if (!market || !outcome) reject('INVALID_INPUT', 'Outcome index is not in this market');
      let book;
      if (platform === 'kalshi') {
        if (index > 1) reject('INVALID_INPUT', 'Kalshi outcome index must be 0 or 1');
        const requestedDepth = integer(args.depth ?? 20, 'depth', 1, 100);
        book = kalshiDepth(
          await get(
            'kalshi',
            `/markets/${encodeURIComponent(marketId(platform, args.id))}/orderbook`,
            { depth: requestedDepth },
            {},
            signal,
          ),
          index,
          requestedDepth,
        );
      } else {
        const tokenId = string(
          outcome.tokenId,
          'outcome token',
          /^(?:[0-9]{1,100}|0x[0-9a-fA-F]{1,100})$/,
          102,
        );
        book = polymarketDepth(
          await get('clob', '/book', { token_id: tokenId }, {}, signal),
          tokenId,
          market.conditionId,
        );
      }
      return envelope(
        platform,
        {
          marketId: args.id,
          outcome: outcome.label,
          outcomeIndex: index,
          rules: market.rules,
          closesAt: market.closesAt,
          ...(platform === 'polymarket'
            ? {
                binding: { assetId: outcome.tokenId, conditionId: market.conditionId },
                active:
                  market.status === 'active' &&
                  z
                    .object({ closed: z.literal(false), enableOrderBook: z.literal(true) })
                    .safeParse(market.raw).success &&
                  market.outcomes.every((o) => !!o.tokenId) &&
                  new Set(market.outcomes.map((o) => o.tokenId)).size === market.outcomes.length &&
                  new Set(market.outcomes.map((o) => o.label)).size === market.outcomes.length,
              }
            : {}),
          ...book,
        },
        {
          asOf: book.asOf,
          missing: book.missing,
          priceUnit: 'USD_per_1_USD_binary_payout',
          quantityUnit: 'CONTRACTS',
          accessMode: 'READ_ONLY',
          complete: false,
        },
      );
    }
    return readMarkets(operation, args, platform, limit, signal);
  }
  async function readMarkets(
    operation: string,
    args: ReadArguments,
    platform: 'kalshi' | 'polymarket',
    limit: number,
    signal?: AbortSignal,
  ): Promise<ProviderEnvelope<PredictionMarket[]>> {
    let path = '/markets';
    let params: ReadParams = {};
    let data: PredictionMarket[];
    let nextCursor: string | null = null;
    if (operation === 'predict.detail') {
      const pattern = platform === 'polymarket' ? /^\d{1,30}$/ : /^[A-Z0-9_.-]{1,200}$/;
      path += '/' + encodeURIComponent(string(args.id, 'market id', pattern));
    } else if (platform === 'kalshi') {
      params = {
        limit: Math.min(limit, 1000),
        status: enumOf(args.status ?? 'open', 'status', ['unopened', 'open', 'closed', 'settled']),
      };
      if (args.cursor !== undefined) params.cursor = token(args.cursor);
      if (args.eventId !== undefined)
        params.event_ticker = string(args.eventId, 'eventId', /^[A-Z0-9_.-]{1,200}$/);
    } else {
      params = {
        limit,
        offset: integer(args.offset ?? 0, 'offset', 0, 100000),
        closed: args.closed === true,
        active: args.closed === true ? undefined : true,
      };
      if (args.slug !== undefined) params.slug = string(args.slug, 'slug', /^[a-z0-9-]{1,200}$/);
    }
    const raw = await get(platform, path, params, {}, signal);
    if (platform === 'kalshi') {
      const response = upstreamObject(raw);
      const sourceRows =
        operation === 'predict.detail' ? [upstreamObject(response.market)] : rows(response.markets);
      nextCursor = sourceText(response.cursor, 'cursor') || null;
      data = sourceRows.slice(0, limit).map(normalizeKalshi);
    } else
      data = (operation === 'predict.detail' ? [upstreamObject(raw)] : rows(raw))
        .slice(0, limit)
        .map(normalizePolymarket);
    if (operation === 'predict.detail' && data[0]?.id !== marketId(platform, args.id))
      reject(
        'UPSTREAM_SCHEMA',
        'Prediction detail identity does not match the requested market',
        502,
      );
    const extraMissing: string[] = [];
    if (operation === 'predict.detail' && args.includeSettlement === true && data[0]) {
      const row =
        platform === 'kalshi' ? upstreamObject(upstreamObject(raw).market) : upstreamObject(raw);
      const evidence = await predictionSettlement(platform, row, transport, signal);
      data[0].settlement = evidence;
      for (const out of data[0].outcomes) out.priceImpliedPercent = impliedPercent(out.price);
      if (evidence.platform === 'kalshi') {
        if (!evidence.primary) extraMissing.push('rules_primary');
        if (!evidence.series?.terms) extraMissing.push('contract_terms_url');
        if (!evidence.series?.sources.length) extraMissing.push('settlement_sources');
      } else {
        if (!evidence.description) extraMissing.push('description');
        if (!evidence.resolutionSource) extraMissing.push('resolutionSource');
      }
    }
    if (platform === 'polymarket' && operation === 'predict.markets') {
      const now = options.now ?? Date.now;
      const requestedEnd = Math.floor(now() / 60000) * 60;
      data = await enrichPolymarketActivity(data, transport, {
        now,
        requestedEnd,
        timeoutMs: settings.limits.timeoutMs,
        signal,
      });
      data = await enrichPolymarketTradeActivity(data, transport, {
        now,
        requestedEnd,
        timeoutMs: settings.limits.timeoutMs,
        maxItems: settings.limits.maxItems,
        maxPages: settings.limits.maxPages,
        signal,
      });
    }
    if (platform === 'kalshi' && operation === 'predict.markets')
      data = await enrichKalshiActivity(data, transport, {
        now: options.now ?? Date.now,
        timeoutMs: settings.limits.timeoutMs,
        maxItems: settings.limits.maxItems,
        maxPages: settings.limits.maxPages,
        signal,
      });
    return envelope(platform, data, {
      asOf: latest(data.map((item) => item.asOf)),
      missing: [
        'prices_are_not_objective_probabilities',
        'quote_timestamp_not_verified',
        'market_update_is_not_quote_timestamp',
        ...extraMissing,
        ...(platform === 'polymarket' ? ['per_outcome_bid_ask_requires_clob'] : []),
      ],
      nextCursor,
      complete:
        operation === 'predict.detail'
          ? !extraMissing.length
          : platform === 'kalshi'
            ? !nextCursor
            : data.length < limit,
      priceUnit: 'USD_per_1_USD_binary_payout',
      documentation:
        operation === 'predict.detail'
          ? platform === 'kalshi'
            ? 'https://docs.kalshi.com/api-reference/market/get-market'
            : 'https://docs.polymarket.com/api-reference/markets/get-market-by-id'
          : platform === 'kalshi'
            ? 'https://docs.kalshi.com/api-reference/market/get-markets'
            : 'https://docs.polymarket.com/api-reference/markets/list-markets',
    });
  }
  return { predict };
}
