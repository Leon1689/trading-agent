import { createHash } from 'node:crypto';
import { PredictionActivitySchema } from '../../contracts/src/prediction-activity.ts';
import type { PredictionActivity } from '../../contracts/src/prediction-activity.ts';
import {
  PolymarketTradePageSchema,
  PolymarketTradeWindowSchema,
} from '../../contracts/src/polymarket-trade-window.ts';
import type { PolymarketTradeWindow } from '../../contracts/src/polymarket-trade-window.ts';
import {
  PolymarketHistoryMarketIdentitySchema,
  PolymarketTokenIdentitySchema,
} from '../../contracts/src/prediction-price-window.ts';
import { tradeWindowQuantity } from '../../domain/src/prediction-trade-window.ts';
import type { ReadOnlyTransport } from './read-transport.ts';

interface ActivityMarket {
  id: string | null;
  conditionId?: string | null;
  activity: PredictionActivity | null;
  outcomes: readonly { label: string; tokenId?: string | null }[];
}
function missing<T extends ActivityMarket>(row: T, reason: string): T {
  if (!row.activity) return row;
  const volume = { ...row.activity.volume, value: null };
  delete volume.window;
  return {
    ...row,
    activity: PredictionActivitySchema.parse({
      ...row.activity,
      volume,
      missing: [...new Set([...row.activity.missing, reason])],
    }),
  };
}
/** Market queries ignore start/end. Walk descending public taker fills until coverage is proven. */
export async function enrichPolymarketTradeActivity<T extends ActivityMarket>(
  rows: readonly T[],
  transport: Pick<ReadOnlyTransport, 'get'>,
  options: {
    now: () => number;
    requestedEnd?: number;
    timeoutMs: number;
    maxItems: number;
    maxPages: number;
    signal?: AbortSignal;
  },
): Promise<T[]> {
  options.signal?.throwIfAborted();
  const end = options.requestedEnd ?? Math.floor(options.now() / 60000) * 60;
  const start = end - 86400;
  if (!Number.isSafeInteger(start) || start <= 0 || end > 253402300799 || end % 60 !== 0)
    return rows.map((row) => missing(row, 'trade_window_clock_unavailable'));
  const pageSize = Math.max(1, Math.min(1000, options.maxItems));
  const pageLimit = Math.max(1, Math.min(5, options.maxPages));
  const deadline = AbortSignal.timeout(Math.max(1, Math.min(30000, options.timeoutMs)));
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const ids = new Map<string | null, number>();
  const conditions = new Map<string, number>();
  for (const row of rows) {
    ids.set(row.id, (ids.get(row.id) ?? 0) + 1);
    if (row.conditionId) {
      const key = row.conditionId.toLowerCase();
      conditions.set(key, (conditions.get(key) ?? 0) + 1);
    }
  }
  const result: T[] = [];
  let sampled = 0;
  for (const row of rows) {
    options.signal?.throwIfAborted();
    const parsed = PolymarketHistoryMarketIdentitySchema.safeParse(row);
    if (
      !parsed.success ||
      ids.get(row.id) !== 1 ||
      conditions.get(parsed.data.conditionId.toLowerCase()) !== 1 ||
      !row.activity ||
      row.activity.platform !== 'polymarket' ||
      row.activity.marketId !== row.id
    ) {
      result.push(missing(row, 'trade_window_identity_unavailable'));
      continue;
    }
    if (sampled >= 10 || deadline.aborted) {
      result.push(
        missing(
          row,
          deadline.aborted ? 'trade_window_deadline_reached' : 'trade_window_sample_limit',
        ),
      );
      continue;
    }
    sampled++;
    try {
      const market = parsed.data;
      const tokenIds = [market.outcomes[0]!.tokenId, market.outcomes[1]!.tokenId] as const;
      const identity = PolymarketTokenIdentitySchema.parse(
        await transport.get(
          'clob',
          `/markets-by-token/${encodeURIComponent(tokenIds[0])}`,
          {},
          {},
          signal,
        ),
      );
      signal.throwIfAborted();
      if (
        identity.condition_id.toLowerCase() !== market.conditionId.toLowerCase() ||
        identity.primary_token_id !== tokenIds[0] ||
        identity.secondary_token_id !== tokenIds[1]
      )
        throw new Error('Trade market identity mismatch');
      const observations: PolymarketTradeWindow['observations'] = [];
      const seen = new Set<string>();
      const cursors = new Set<string>();
      let cursor: string | null = null;
      let pages = 0;
      let finalHasMore = true;
      let reached = false;
      let previous = Infinity;
      do {
        signal.throwIfAborted();
        const page = PolymarketTradePageSchema.parse(
          await transport.get(
            'polymarket_history',
            '/v2/trades',
            {
              condition: market.conditionId,
              limit: pageSize,
              taker_only: true,
              filter_type: 'TOKENS',
              filter_amount: '0.01',
              ...(cursor ? { cursor } : {}),
            },
            {},
            signal,
          ),
        );
        signal.throwIfAborted();
        pages++;
        if (
          page.data.length > pageSize ||
          page.pagination.limit !== pageSize ||
          page.pagination.has_more !== (page.pagination.next_cursor !== null) ||
          (page.data.length === 0 && page.pagination.has_more)
        )
          throw new Error('Invalid trade pagination');
        for (const trade of page.data) {
          if (
            trade.condition_id.toLowerCase() !== market.conditionId.toLowerCase() ||
            trade.token_id !== tokenIds[trade.outcome_index] ||
            trade.timestamp > previous ||
            trade.timestamp * 1000 > options.now()
          )
            throw new Error('Trade identity or order mismatch');
          previous = trade.timestamp;
          // No source fill ID is exposed. Indistinguishable tuples are ambiguous, never silently deduplicated.
          const id = createHash('sha256')
            .update(
              JSON.stringify([
                trade.transaction_hash.toLowerCase(),
                trade.proxy_wallet.toLowerCase(),
                trade.side,
                trade.token_id,
                trade.timestamp,
                trade.size,
                trade.price,
              ]),
            )
            .digest('hex');
          if (seen.has(id)) throw new Error('Ambiguous duplicate trade');
          seen.add(id);
          observations.push({
            id,
            at: new Date(trade.timestamp * 1000).toISOString(),
            tokenId: trade.token_id,
            quantity: trade.size,
            price: trade.price,
          });
        }
        finalHasMore = page.pagination.has_more;
        reached = previous <= start;
        cursor = page.pagination.next_cursor;
        if (cursor && cursors.has(cursor)) throw new Error('Repeated trade cursor');
        if (cursor) cursors.add(cursor);
        if (reached || !finalHasMore) break;
        if (pages >= pageLimit) throw new Error('Incomplete trade window');
      } while (cursor);
      const requestedStartAt = new Date(start * 1000).toISOString();
      const requestedEndAt = new Date(end * 1000).toISOString();
      const included = observations.filter(
        (point) => Date.parse(point.at) > start * 1000 && Date.parse(point.at) <= end * 1000,
      );
      const window = PolymarketTradeWindowSchema.parse({
        source: 'POLYMARKET_DATA_V2_TRADES',
        marketId: market.id,
        conditionId: market.conditionId,
        tokenIds,
        requestedStartAt,
        requestedEndAt,
        readAt: new Date(options.now()).toISOString(),
        interval: '(start,end]',
        takerOnly: true,
        minimumQuantity: '0.01',
        coverage: reached ? 'REACHED_START' : 'SOURCE_PAGINATION_EXHAUSTED',
        finalHasMore,
        quantity: tradeWindowQuantity(
          included.map((point) => ({ ...point, yesPrice: point.price })),
          requestedStartAt,
        ),
        tradeCount: included.length,
        pages,
        pageSize,
        pageLimit,
        observations,
      });
      result.push({
        ...row,
        activity: PredictionActivitySchema.parse({
          ...row.activity,
          volume: { value: null, unit: 'SHARES', sourceField: 'v2/trades.size', window },
          missing: row.activity.missing
            .map((reason) =>
              reason === 'volume_and_liquidity_units_unverified'
                ? 'liquidity_units_unverified'
                : reason,
            )
            .filter(
              (reason) =>
                ![
                  'volume_24h_unavailable',
                  'volume_statistics_window_endpoints_not_supplied',
                  'statistics_window_endpoints_not_supplied',
                ].includes(reason),
            ),
        }),
      });
    } catch {
      options.signal?.throwIfAborted();
      result.push(
        missing(
          row,
          deadline.aborted
            ? 'trade_window_deadline_reached'
            : 'trade_window_source_incomplete_or_invalid',
        ),
      );
    }
  }
  return result;
}
