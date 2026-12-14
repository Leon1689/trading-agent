import { z } from 'zod';
import { PredictionActivitySchema } from '../../contracts/src/prediction-activity.ts';
import type { PredictionActivity } from '../../contracts/src/prediction-activity.ts';
import {
  KalshiTradePageSchema,
  KalshiTradeWindowSchema,
} from '../../contracts/src/kalshi-trade-window.ts';
import {
  tradeInstant,
  tradeAsOf,
  tradeWindowQuantity,
} from '../../domain/src/prediction-trade-window.ts';
import type { TradeObservation } from '../../domain/src/prediction-trade-window.ts';
import { predictionWindowChange } from '../../domain/src/prediction-price-window.ts';
import type { ReadOnlyTransport } from './read-transport.ts';

interface ActivityMarket {
  id: string | null;
  platform: string;
  activity: PredictionActivity | null;
  outcomes: readonly { label: string }[];
  raw: unknown;
}
function missing<T extends ActivityMarket>(row: T, reason: string): T {
  if (!row.activity) return row;
  const volume = { ...row.activity.volume, value: null };
  const change = {
    ...row.activity.change,
    percentagePoints: null,
    outcomeIndex: null,
    outcomeLabel: null,
    basis: 'UNAVAILABLE' as const,
    estimated: false,
  };
  delete volume.window;
  delete change.window;
  return {
    ...row,
    activity: PredictionActivitySchema.parse({
      ...row.activity,
      volume,
      change,
      missing: [...new Set([...row.activity.missing, reason])],
    }),
  };
}

/** Public GETs only; one deadline, at most ten identities and five configured pages per market. */
export async function enrichKalshiActivity<T extends ActivityMarket>(
  rows: readonly T[],
  transport: Pick<ReadOnlyTransport, 'get'>,
  options: {
    now: () => number;
    timeoutMs: number;
    maxItems: number;
    maxPages: number;
    signal?: AbortSignal;
  },
): Promise<T[]> {
  options.signal?.throwIfAborted();
  const end = Math.floor(options.now() / 60_000) * 60;
  const start = end - 86_400;
  if (!Number.isSafeInteger(start) || start <= 300 || end > 253402300799)
    return rows.map((row) => missing(row, 'trade_window_clock_unavailable'));
  const pageSize = Math.max(1, Math.min(1000, options.maxItems));
  const pageLimit = Math.max(1, Math.min(5, options.maxPages));
  const deadline = AbortSignal.timeout(Math.max(1, Math.min(30_000, options.timeoutMs)));
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const ids = new Map<string | null, number>();
  for (const row of rows) ids.set(row.id, (ids.get(row.id) ?? 0) + 1);
  const result: T[] = [];
  let sampled = 0;
  for (const row of rows) {
    options.signal?.throwIfAborted();
    const id = z
      .string()
      .regex(/^[A-Z0-9_.-]{1,200}$/)
      .safeParse(row.id);
    if (
      !id.success ||
      ids.get(row.id) !== 1 ||
      row.platform !== 'kalshi' ||
      !row.activity ||
      row.activity.platform !== 'kalshi' ||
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
      const observations: TradeObservation[] = [];
      const seenIds = new Set<string>();
      const seenCursors = new Set<string>();
      let cursor = '';
      let pages = 0;
      do {
        signal.throwIfAborted();
        const page = KalshiTradePageSchema.parse(
          await transport.get(
            'kalshi',
            '/markets/trades',
            {
              ticker: id.data,
              min_ts: start - 300,
              max_ts: end,
              limit: pageSize,
              ...(cursor ? { cursor } : {}),
            },
            {},
            signal,
          ),
        );
        signal.throwIfAborted();
        pages++;
        if (page.trades.length > pageSize) throw new Error('Trade page exceeds request limit');
        for (const trade of page.trades) {
          const at = tradeInstant(trade.created_time);
          if (
            trade.ticker !== id.data ||
            seenIds.has(trade.trade_id) ||
            at === null ||
            at < BigInt(start - 300) * 1_000_000_000n ||
            at > BigInt(end) * 1_000_000_000n
          )
            throw new Error('Trade identity, uniqueness or time mismatch');
          seenIds.add(trade.trade_id);
          observations.push({
            id: trade.trade_id,
            at: trade.created_time,
            quantity: trade.count_fp,
            yesPrice: trade.yes_price_dollars,
          });
        }
        cursor = page.cursor;
        if (cursor && (seenCursors.has(cursor) || pages >= pageLimit || page.trades.length === 0))
          throw new Error('Trade pagination incomplete');
        seenCursors.add(cursor);
      } while (cursor);
      const requestedStartAt = new Date(start * 1000).toISOString();
      const requestedEndAt = new Date(end * 1000).toISOString();
      const readAt = new Date(options.now()).toISOString();
      const window = KalshiTradeWindowSchema.parse({
        source: 'KALSHI_PUBLIC_TRADES',
        marketId: id.data,
        requestedStartAt,
        requestedEndAt,
        readAt,
        interval: '(start,end]',
        coverage: 'SOURCE_PAGINATION_EXHAUSTED',
        quantity: tradeWindowQuantity(observations, requestedStartAt),
        tradeCount: observations.filter(
          (point) => tradeInstant(point.at)! > BigInt(start) * 1_000_000_000n,
        ).length,
        pages,
        pageSize,
        pageLimit,
        observations,
      });
      const startObservation = tradeAsOf(observations, requestedStartAt);
      const endObservation = tradeAsOf(observations, requestedEndAt);
      const binary = z
        .object({
          market_type: z.literal('binary'),
          notional_value_dollars: z.string().regex(/^1(?:\.0+)?$/),
        })
        .safeParse(row.raw).success;
      const priceWindow =
        binary && row.outcomes[0]?.label && startObservation && endObservation
          ? {
              source: 'KALSHI_PUBLIC_TRADES' as const,
              marketId: id.data,
              requestedStartAt,
              requestedEndAt,
              readAt,
              maxLagSeconds: 300 as const,
              startObservation,
              endObservation,
            }
          : null;
      const baseline = missing(row, 'trade_window_price_observations_unavailable').activity!;
      const excluded = new Set([
        'statistics_window_endpoints_not_supplied',
        'volume_24h_unavailable',
      ]);
      result.push({
        ...row,
        activity: PredictionActivitySchema.parse({
          ...baseline,
          volume: {
            ...baseline.volume,
            value: null,
            sourceField: 'markets/trades.count_fp',
            window,
          },
          change: priceWindow
            ? {
                ...baseline.change,
                window: priceWindow,
                percentagePoints: predictionWindowChange(priceWindow),
                outcomeIndex: 0,
                outcomeLabel: row.outcomes[0]!.label,
                basis: 'DERIVED_YES_TRADES_WINDOW',
                estimated: true,
                sourceFields: [
                  'markets/trades.yes_price_dollars',
                  'markets/trades.created_time',
                  'market_type',
                  'notional_value_dollars',
                ],
              }
            : baseline.change,
          missing: baseline.missing.filter(
            (reason) =>
              !excluded.has(reason) &&
              !(
                priceWindow &&
                [
                  'trade_window_price_observations_unavailable',
                  'outcome_price_change_unavailable',
                ].includes(reason)
              ),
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
