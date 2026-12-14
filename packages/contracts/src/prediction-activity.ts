import { z } from 'zod';
import { KalshiTradeWindowSchema, kalshiTradeInstant } from './kalshi-trade-window.ts';
import { PolymarketTradeWindowSchema } from './polymarket-trade-window.ts';
import { PredictionPriceWindowSchema } from './prediction-price-window.ts';

const amount = z.number().finite().min(0).max(1e15).nullable();
export const PredictionActivitySchema = z
  .strictObject({
    version: z.literal(1),
    platform: z.enum(['kalshi', 'polymarket']),
    marketId: z.string().min(1),
    durationHours: z.literal(24),
    windowStart: z.null(),
    windowEnd: z.null(),
    windowBasis: z.literal('SOURCE_ROLLING_WINDOW_ENDPOINTS_UNKNOWN'),
    volume: z.strictObject({
      value: amount,
      window: z
        .discriminatedUnion('source', [KalshiTradeWindowSchema, PolymarketTradeWindowSchema])
        .optional(),
      unit: z.enum(['CONTRACTS', 'SHARES', 'SOURCE_UNIT_UNSPECIFIED']),
      sourceField: z.string(),
    }),
    change: z.strictObject({
      window: PredictionPriceWindowSchema.optional(),
      percentagePoints: z.number().finite().min(-100).max(100).nullable(),
      outcomeIndex: z.number().int().nonnegative().nullable(),
      outcomeLabel: z.string().nullable(),
      basis: z.enum([
        'DERIVED_YES_LAST_TRADE',
        'DERIVED_OUTCOME_AS_OF_HISTORY',
        'DERIVED_YES_TRADES_WINDOW',
        'UNAVAILABLE',
      ]),
      estimated: z.boolean(),
      sourceFields: z.array(z.string()),
      rawSourceValue: z.number().finite().nullable(),
    }),
    liquidity: z.strictObject({
      reportedValue: amount,
      unit: z.enum(['SOURCE_UNIT_UNSPECIFIED', 'UNAVAILABLE']),
      sourceField: z.string().nullable(),
      yesBidContracts: amount,
      yesAskContracts: amount,
    }),
    missing: z.array(z.string()),
  })
  .superRefine((value, context) => {
    const volumeWindow = value.volume.window;
    if (
      volumeWindow?.source === 'KALSHI_PUBLIC_TRADES' &&
      (value.platform !== 'kalshi' ||
        volumeWindow.marketId !== value.marketId ||
        value.volume.value !== null ||
        value.volume.unit !== 'CONTRACTS' ||
        value.volume.sourceField !== 'markets/trades.count_fp')
    )
      context.addIssue({ code: 'custom', message: 'Trade volume identity and unit mismatch.' });
    if (
      volumeWindow?.source === 'POLYMARKET_DATA_V2_TRADES' &&
      (value.platform !== 'polymarket' ||
        volumeWindow.marketId !== value.marketId ||
        value.volume.value !== null ||
        value.volume.unit !== 'SHARES' ||
        value.volume.sourceField !== 'v2/trades.size')
    )
      context.addIssue({
        code: 'custom',
        message: 'Filtered share volume identity or unit mismatch.',
      });
    const change = value.change;
    if (
      volumeWindow?.source === 'POLYMARKET_DATA_V2_TRADES' &&
      change.window &&
      (change.window.source !== 'POLYMARKET_DATA_V2_AS_OF' ||
        change.window.conditionId.toLowerCase() !== volumeWindow.conditionId.toLowerCase() ||
        change.window.tokenId !== volumeWindow.tokenIds[0] ||
        change.window.requestedStartAt !== volumeWindow.requestedStartAt ||
        change.window.requestedEndAt !== volumeWindow.requestedEndAt)
    )
      context.addIssue({
        code: 'custom',
        message: 'Trade and price windows must share identity and boundaries.',
      });
    if (
      change.basis === 'DERIVED_YES_TRADES_WINDOW' ||
      change.window?.source === 'KALSHI_PUBLIC_TRADES'
    ) {
      const window = change.window;
      const pointsMatch =
        window &&
        volumeWindow?.source === 'KALSHI_PUBLIC_TRADES' &&
        ([
          [window.startObservation, window.requestedStartAt],
          [window.endObservation, window.requestedEndAt],
        ] as const);
      const observationsMatch =
        pointsMatch &&
        pointsMatch.every(([point, boundary]) => {
          if (
            typeof point === 'string' ||
            typeof boundary !== 'string' ||
            kalshiTradeInstant(boundary) === null ||
            kalshiTradeInstant(point.at) === null
          )
            return false;
          const candidates = volumeWindow.observations.filter(
            (item) =>
              kalshiTradeInstant(item.at) !== null &&
              kalshiTradeInstant(item.at)! <= kalshiTradeInstant(boundary)!,
          );
          const latest = candidates.reduce(
            (time, item) =>
              kalshiTradeInstant(item.at)! > time ? kalshiTradeInstant(item.at)! : time,
            -1n,
          );
          const last = candidates.filter((item) => kalshiTradeInstant(item.at) === latest);
          return (
            kalshiTradeInstant(point.at) === latest &&
            kalshiTradeInstant(boundary)! - latest <= 300_000_000_000n &&
            point.resolutionSeconds === 0 &&
            last.length > 0 &&
            new Set(last.map((item) => item.yesPrice)).size === 1 &&
            point.price === Number(last[0]!.yesPrice)
          );
        });
      if (
        value.platform !== 'kalshi' ||
        change.basis !== 'DERIVED_YES_TRADES_WINDOW' ||
        !window ||
        window.source !== 'KALSHI_PUBLIC_TRADES' ||
        window.marketId !== value.marketId ||
        volumeWindow?.source !== 'KALSHI_PUBLIC_TRADES' ||
        window.requestedStartAt !== volumeWindow.requestedStartAt ||
        window.requestedEndAt !== volumeWindow.requestedEndAt ||
        window.readAt !== volumeWindow.readAt ||
        !observationsMatch ||
        change.outcomeIndex !== 0 ||
        !change.outcomeLabel ||
        !change.estimated ||
        change.percentagePoints !==
          Number(((window.endObservation.price - window.startObservation.price) * 100).toFixed(10))
      )
        context.addIssue({
          code: 'custom',
          message: 'Trade price changes require matching observations and outcome evidence.',
        });
      return;
    }
    const historical = change.basis === 'DERIVED_OUTCOME_AS_OF_HISTORY';
    if (historical || change.window) {
      const window = change.window;
      const expected = window
        ? Number(((window.endObservation.price - window.startObservation.price) * 100).toFixed(10))
        : null;
      if (
        !historical ||
        value.platform !== 'polymarket' ||
        !window ||
        window.source !== 'POLYMARKET_DATA_V2_AS_OF' ||
        change.outcomeIndex !== 0 ||
        !change.outcomeLabel ||
        !change.estimated ||
        change.percentagePoints === null ||
        change.percentagePoints !== expected
      )
        context.addIssue({
          code: 'custom',
          message: 'Historical price changes require matching outcome and observation evidence.',
        });
      return;
    }
    if (
      change.percentagePoints !== null &&
      (value.platform !== 'kalshi' ||
        change.outcomeIndex !== 0 ||
        !change.outcomeLabel ||
        change.basis !== 'DERIVED_YES_LAST_TRADE' ||
        !change.estimated)
    )
      context.addIssue({
        code: 'custom',
        message: 'A price change must identify the verified YES basis.',
      });
  });
export type PredictionActivity = z.infer<typeof PredictionActivitySchema>;
export type PredictionActivityRanking = 'volume' | 'movers';

export const PredictionActivityRowSchema = z.looseObject({
  id: z.string().min(1),
  platform: z.enum(['kalshi', 'polymarket']),
  activity: PredictionActivitySchema,
});
export type PredictionActivityRow = z.infer<typeof PredictionActivityRowSchema>;

export const PredictionActivityBoardSchema = z
  .strictObject({
    version: z.literal(1),
    platform: z.enum(['kalshi', 'polymarket']),
    coverage: z.literal('RETURNED_PAGE_ONLY'),
    inputCount: z.number().int().nonnegative(),
    invalidCount: z.number().int().nonnegative(),
    rows: z.array(
      z.strictObject({
        id: z.string().min(1),
        title: z.string(),
        metadataUpdatedAt: z.iso.datetime({ offset: true }).nullable(),
        outcomes: z.array(z.string()),
        activity: PredictionActivitySchema,
      }),
    ),
    volumeOrder: z.array(z.string()),
    moversOrder: z.array(z.string()),
  })
  .superRefine((board, context) => {
    const ids = board.rows.map((row) => row.id);
    if (
      new Set(ids).size !== ids.length ||
      board.rows.length + board.invalidCount > board.inputCount ||
      board.rows.some(
        (row) => row.activity.marketId !== row.id || row.activity.platform !== board.platform,
      ) ||
      board.rows.some(
        (row) =>
          row.activity.change.window &&
          row.activity.change.outcomeLabel !== row.outcomes[row.activity.change.outcomeIndex ?? -1],
      ) ||
      [board.volumeOrder, board.moversOrder].some(
        (order) => new Set(order).size !== order.length || order.some((id) => !ids.includes(id)),
      )
    )
      context.addIssue({
        code: 'custom',
        message: 'Activity board identity or coverage is invalid',
      });
  });
export type PredictionActivityBoard = z.infer<typeof PredictionActivityBoardSchema>;
