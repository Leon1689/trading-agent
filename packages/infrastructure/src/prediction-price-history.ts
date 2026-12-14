import { PredictionActivitySchema } from '../../contracts/src/prediction-activity.ts';
import type { PredictionActivity } from '../../contracts/src/prediction-activity.ts';
import {
  PolymarketAsOfPageSchema,
  PolymarketHistoryMarketIdentitySchema,
  PolymarketTokenIdentitySchema,
  PredictionPriceWindowSchema,
} from '../../contracts/src/prediction-price-window.ts';
import { predictionWindowChange } from '../../domain/src/prediction-price-window.ts';
import type { ReadOnlyTransport } from './read-transport.ts';

interface ActivityMarket {
  id: string | null;
  conditionId?: string | null;
  activity: PredictionActivity | null;
  outcomes: readonly { label: string; tokenId?: string | null }[];
}

function missing<T extends ActivityMarket>(row: T, reason: string): T {
  if (!row.activity) return row;
  const change = { ...row.activity.change };
  delete change.window;
  return {
    ...row,
    activity: PredictionActivitySchema.parse({
      ...row.activity,
      change: {
        ...change,
        percentagePoints: null,
        outcomeIndex: null,
        outcomeLabel: null,
        basis: 'UNAVAILABLE',
        estimated: false,
      },
      missing: [...new Set([...row.activity.missing, reason])],
    }),
  };
}

/** Public research, at most ten token identities and thirty GETs under one page deadline. */
export async function enrichPolymarketActivity<T extends ActivityMarket>(
  rows: readonly T[],
  transport: Pick<ReadOnlyTransport, 'get'>,
  options: { now: () => number; requestedEnd?: number; timeoutMs: number; signal?: AbortSignal },
): Promise<T[]> {
  options.signal?.throwIfAborted();
  const requestedEnd = options.requestedEnd ?? Math.floor(options.now() / 60_000) * 60;
  const requestedStart = requestedEnd - 86_400;
  if (!Number.isSafeInteger(requestedStart) || requestedStart <= 0 || requestedEnd > 253402300799)
    return rows.map((row) => missing(row, 'price_history_clock_unavailable'));
  const deadline = AbortSignal.timeout(Math.max(1, Math.min(30_000, options.timeoutMs)));
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  const counts = new Map<string | null, number>();
  const tokenCounts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
    const tokenId = row.outcomes[0]?.tokenId;
    if (tokenId) tokenCounts.set(tokenId, (tokenCounts.get(tokenId) ?? 0) + 1);
  }
  const result: T[] = [];
  let sampled = 0;
  for (const row of rows) {
    options.signal?.throwIfAborted();
    const parsed = PolymarketHistoryMarketIdentitySchema.safeParse(row);
    if (
      !parsed.success ||
      counts.get(row.id) !== 1 ||
      tokenCounts.get(parsed.data.outcomes[0]!.tokenId) !== 1 ||
      !row.activity ||
      row.activity.platform !== 'polymarket' ||
      row.activity.marketId !== row.id
    ) {
      result.push(missing(row, 'price_history_identity_unavailable'));
      continue;
    }
    if (sampled >= 10 || deadline.aborted) {
      result.push(
        missing(
          row,
          deadline.aborted ? 'price_history_deadline_reached' : 'price_history_sample_limit',
        ),
      );
      continue;
    }
    sampled++;
    const market = parsed.data;
    const primary = market.outcomes[0]!;
    const secondary = market.outcomes[1]!;
    try {
      const identity = PolymarketTokenIdentitySchema.parse(
        await transport.get(
          'clob',
          `/markets-by-token/${encodeURIComponent(primary.tokenId)}`,
          {},
          {},
          signal,
        ),
      );
      options.signal?.throwIfAborted();
      if (
        identity.condition_id.toLowerCase() !== market.conditionId.toLowerCase() ||
        identity.primary_token_id !== primary.tokenId ||
        identity.secondary_token_id !== secondary.tokenId
      ) {
        result.push(missing(row, 'price_history_identity_mismatch'));
        continue;
      }
      const start = PolymarketAsOfPageSchema.parse(
        await transport.get(
          'polymarket_history',
          '/v2/prices-history',
          { token_id: primary.tokenId, as_of: requestedStart },
          {},
          signal,
        ),
      );
      options.signal?.throwIfAborted();
      if (!start.data[0]) {
        result.push(missing(row, 'price_history_start_unavailable'));
        continue;
      }
      const end = PolymarketAsOfPageSchema.parse(
        await transport.get(
          'polymarket_history',
          '/v2/prices-history',
          { token_id: primary.tokenId, as_of: requestedEnd },
          {},
          signal,
        ),
      );
      options.signal?.throwIfAborted();
      const finish = end.data[0];
      if (!finish) {
        result.push(missing(row, 'price_history_end_unavailable'));
        continue;
      }
      const first = start.data[0];
      const window = PredictionPriceWindowSchema.safeParse({
        source: 'POLYMARKET_DATA_V2_AS_OF',
        tokenId: primary.tokenId,
        conditionId: market.conditionId,
        requestedStartAt: new Date(requestedStart * 1000).toISOString(),
        requestedEndAt: new Date(requestedEnd * 1000).toISOString(),
        readAt: new Date(options.now()).toISOString(),
        maxLagSeconds: 300,
        startObservation: {
          at: new Date(first.timestamp * 1000).toISOString(),
          price: first.price,
          resolutionSeconds: first.resolution_seconds,
        },
        endObservation: {
          at: new Date(finish.timestamp * 1000).toISOString(),
          price: finish.price,
          resolutionSeconds: finish.resolution_seconds,
        },
      });
      const percentagePoints = window.success ? predictionWindowChange(window.data) : null;
      if (!window.success || percentagePoints === null) {
        result.push(missing(row, 'price_history_window_or_freshness_invalid'));
        continue;
      }
      const excluded = new Set([
        'price_change_outcome_and_units_unverified',
        'outcome_price_change_unavailable',
        'statistics_window_endpoints_not_supplied',
      ]);
      result.push({
        ...row,
        activity: PredictionActivitySchema.parse({
          ...row.activity,
          change: {
            ...row.activity.change,
            window: window.data,
            percentagePoints,
            outcomeIndex: 0,
            outcomeLabel: primary.label,
            basis: 'DERIVED_OUTCOME_AS_OF_HISTORY',
            estimated: true,
            sourceFields: [
              'prices-history.price',
              'prices-history.timestamp',
              'prices-history.resolution_seconds',
              'markets-by-token.condition_id',
              'markets-by-token.primary_token_id',
            ],
          },
          missing: [
            ...row.activity.missing.filter((reason) => !excluded.has(reason)),
            'volume_statistics_window_endpoints_not_supplied',
          ],
        }),
      });
    } catch {
      options.signal?.throwIfAborted();
      result.push(
        missing(
          row,
          deadline.aborted
            ? 'price_history_deadline_reached'
            : 'price_history_source_unavailable_or_invalid',
        ),
      );
    }
  }
  return result;
}
