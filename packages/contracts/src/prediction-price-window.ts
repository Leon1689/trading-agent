import { z } from 'zod';

const observation = z.strictObject({
  at: z.iso.datetime({ offset: true }),
  price: z.number().finite().min(0).max(1),
  resolutionSeconds: z.number().int().min(0).max(300),
});
/** Per-change window. It does not assign a timestamp or unit to Gamma's rolling volume. */
const windowFields = {
  requestedStartAt: z.iso.datetime({ offset: true }),
  requestedEndAt: z.iso.datetime({ offset: true }),
  readAt: z.iso.datetime({ offset: true }),
  maxLagSeconds: z.literal(300),
  startObservation: observation,
  endObservation: observation,
};
export const PredictionPriceWindowSchema = z
  .discriminatedUnion('source', [
    z.strictObject({
      ...windowFields,
      source: z.literal('POLYMARKET_DATA_V2_AS_OF'),
      tokenId: z.string().regex(/^\d{1,100}$/),
      conditionId: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
    }),
    z.strictObject({
      ...windowFields,
      source: z.literal('KALSHI_PUBLIC_TRADES'),
      marketId: z.string().regex(/^[A-Z0-9_.-]{1,200}$/),
    }),
  ])
  .superRefine((window, context) => {
    const start = Date.parse(window.requestedStartAt);
    const end = Date.parse(window.requestedEndAt);
    const points = [
      [window.startObservation, start],
      [window.endObservation, end],
    ] as const;
    if (
      end - start !== 86_400_000 ||
      Date.parse(window.readAt) < end ||
      points.some(([point, boundary]) => {
        const at = Date.parse(point.at);
        return at + point.resolutionSeconds * 1000 > boundary || boundary - at > 300_000;
      })
    )
      context.addIssue({
        code: 'custom',
        message: 'Price observations must fit the stated 24h as-of boundaries.',
      });
  });
export type PredictionPriceWindow = z.infer<typeof PredictionPriceWindowSchema>;

export const PolymarketHistoryPointSchema = z.object({
  timestamp: z.number().int().positive().max(253402300799),
  price: z.number().finite().min(0).max(1),
  resolution_seconds: z.number().int().nonnegative().max(86400),
});
export const PolymarketAsOfPageSchema = z.object({
  data: z.array(PolymarketHistoryPointSchema).max(1),
  pagination: z.object({
    has_more: z.literal(false),
    next_cursor: z.null(),
    offset: z.literal(0),
    limit: z.number().int().positive().max(10000),
  }),
});
export const PolymarketTokenIdentitySchema = z.object({
  condition_id: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
  primary_token_id: z.string().regex(/^\d{1,100}$/),
  secondary_token_id: z.string().regex(/^\d{1,100}$/),
});
export const PolymarketHistoryMarketIdentitySchema = z
  .object({
    id: z.string().regex(/^\d{1,30}$/),
    conditionId: z.string().regex(/^0x[a-fA-F0-9]{64}$/),
    outcomes: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(500),
          tokenId: z.string().regex(/^\d{1,100}$/),
        }),
      )
      .length(2),
  })
  .refine(
    (value) =>
      value.outcomes[0]?.tokenId !== value.outcomes[1]?.tokenId &&
      value.outcomes[0]?.label !== value.outcomes[1]?.label,
    'Binary outcome identities must be distinct.',
  );
