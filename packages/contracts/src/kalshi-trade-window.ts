import { z } from 'zod';
import { BookPriceSchema, BookQuantitySchema } from './prediction-depth.ts';

export function kalshiTradeInstant(value: string): bigint | null {
  const match = /^(.*:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return null;
  const seconds = Date.parse(match[1]! + match[3]!) / 1000;
  if (!Number.isSafeInteger(seconds)) return null;
  return BigInt(seconds) * 1_000_000_000n + BigInt((match[2] ?? '').padEnd(9, '0'));
}

const instant = z.iso
  .datetime({ offset: true })
  .refine((value) => kalshiTradeInstant(value) !== null);
const ticker = z.string().regex(/^[A-Z0-9_.-]{1,200}$/);
const observation = z.strictObject({
  id: z.string().min(1).max(200),
  at: instant,
  quantity: BookQuantitySchema.refine((value) => value !== '0'),
  yesPrice: BookPriceSchema,
});
export const KalshiTradePageSchema = z.object({
  trades: z
    .array(
      z.object({
        trade_id: z.string().min(1).max(200),
        ticker,
        created_time: instant,
        count_fp: z
          .preprocess(
            (value) => (typeof value === 'string' ? value : undefined),
            BookQuantitySchema,
          )
          .refine((value) => value !== '0'),
        yes_price_dollars: z.preprocess(
          (value) => (typeof value === 'string' ? value : undefined),
          BookPriceSchema,
        ),
      }),
    )
    .max(1000),
  cursor: z
    .string()
    .max(2000)
    .regex(/^[\w+=/.:~-]*$/),
});
const quantity = z.string().regex(/^(?:0|[1-9]\d{0,16})(?:\.\d{1,28})?$/);
function units(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole!) * 10n ** 28n + BigInt(fraction.padEnd(28, '0'));
}
/** Complete only for the bounded source query, not a claim about source ingestion latency. */
export const KalshiTradeWindowSchema = z
  .strictObject({
    source: z.literal('KALSHI_PUBLIC_TRADES'),
    marketId: ticker,
    requestedStartAt: instant,
    requestedEndAt: instant,
    readAt: instant,
    interval: z.literal('(start,end]'),
    coverage: z.literal('SOURCE_PAGINATION_EXHAUSTED'),
    quantity,
    tradeCount: z.number().int().min(0).max(5000),
    pages: z.number().int().min(1).max(5),
    pageSize: z.number().int().min(1).max(1000),
    pageLimit: z.number().int().min(1).max(5),
    observations: z.array(observation).max(5000),
  })
  .superRefine((window, context) => {
    if (
      window.observations.some(
        (point) =>
          !BookQuantitySchema.safeParse(point.quantity).success ||
          kalshiTradeInstant(point.at) === null,
      ) ||
      [window.requestedStartAt, window.requestedEndAt, window.readAt].some(
        (value) => kalshiTradeInstant(value) === null,
      )
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid trade quantity.' });
      return;
    }
    const start = kalshiTradeInstant(window.requestedStartAt)!;
    const end = kalshiTradeInstant(window.requestedEndAt)!;
    const included = window.observations.filter((point) => kalshiTradeInstant(point.at)! > start);
    if (
      end - start !== 86_400_000_000_000n ||
      start % 60_000_000_000n !== 0n ||
      end % 60_000_000_000n !== 0n ||
      kalshiTradeInstant(window.readAt)! < end ||
      window.pages > window.pageLimit ||
      window.observations.length > window.pages * window.pageSize ||
      new Set(window.observations.map((point) => point.id)).size !== window.observations.length ||
      window.observations.some(
        (point) =>
          kalshiTradeInstant(point.at)! < start - 300_000_000_000n ||
          kalshiTradeInstant(point.at)! > end,
      ) ||
      window.tradeCount !== included.length ||
      !quantity.safeParse(window.quantity).success ||
      (quantity.safeParse(window.quantity).success &&
        units(window.quantity) !== included.reduce((sum, point) => sum + units(point.quantity), 0n))
    )
      context.addIssue({
        code: 'custom',
        message: 'Trade volume requires unique, complete and matching 24h observations.',
      });
  });
export type KalshiTradeWindow = z.infer<typeof KalshiTradeWindowSchema>;
