import { z } from 'zod';
import { BookPriceSchema, BookQuantitySchema } from './prediction-depth.ts';

/** Expand the original JSON decimal lexeme without a Number round trip. */
function decimalText(value: unknown): unknown {
  if (typeof value !== 'string' || value.length > 80) return undefined;
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/.exec(value);
  if (!match) return undefined;
  const digits = match[1]! + (match[2] ?? '');
  const point = match[1]!.length + Number(match[3] ?? 0);
  if (point < -28 || point > 13) return undefined;
  const text =
    point <= 0
      ? '0.' + '0'.repeat(-point) + digits
      : point >= digits.length
        ? digits + '0'.repeat(point - digits.length)
        : digits.slice(0, point) + '.' + digits.slice(point);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}
const token = z.string().regex(/^\d{1,100}$/);
const condition = z.string().regex(/^0x[a-fA-F0-9]{64}$/);
const hash = z.string().regex(/^0x[a-fA-F0-9]{64}$/);
const instant = z.iso.datetime({ offset: true }).refine((value) => Date.parse(value) % 1000 === 0);
const aggregate = z.string().regex(/^(?:0|[1-9]\d{0,16})(?:\.\d{1,28})?$/);
function units(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole!) * 10n ** 28n + BigInt(fraction.padEnd(28, '0'));
}
const quantity = BookQuantitySchema.refine((value) => units(value) >= 10n ** 26n);
export const PolymarketTradePageSchema = z.object({
  data: z
    .array(
      z.object({
        proxy_wallet: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
        side: z.enum(['BUY', 'SELL']),
        token_id: token,
        condition_id: condition,
        size: z.preprocess(decimalText, quantity),
        price: z.preprocess(decimalText, BookPriceSchema),
        timestamp: z.number().int().positive().max(253402300799),
        transaction_hash: hash,
        outcome_index: z.union([z.literal(0), z.literal(1)]),
      }),
    )
    .max(1000),
  pagination: z.object({
    limit: z.number().int().min(1).max(1000),
    offset: z.number().int().nonnegative().max(10000000),
    has_more: z.boolean(),
    next_cursor: z
      .string()
      .min(1)
      .max(2000)
      .regex(/^[\w+=/.:~-]+$/)
      .nullable(),
  }),
});
const observation = z.strictObject({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  at: instant,
  tokenId: token,
  quantity,
  price: BookPriceSchema,
});
export const PolymarketTradeWindowSchema = z
  .strictObject({
    source: z.literal('POLYMARKET_DATA_V2_TRADES'),
    marketId: z.string().regex(/^\d{1,30}$/),
    conditionId: condition,
    tokenIds: z.tuple([token, token]),
    requestedStartAt: instant,
    requestedEndAt: instant,
    readAt: z.iso.datetime({ offset: true }),
    interval: z.literal('(start,end]'),
    takerOnly: z.literal(true),
    minimumQuantity: z.literal('0.01'),
    coverage: z.enum(['REACHED_START', 'SOURCE_PAGINATION_EXHAUSTED']),
    finalHasMore: z.boolean(),
    quantity: aggregate,
    tradeCount: z.number().int().min(0).max(5000),
    pages: z.number().int().min(1).max(5),
    pageSize: z.number().int().min(1).max(1000),
    pageLimit: z.number().int().min(1).max(5),
    observations: z.array(observation).min(1).max(5000),
  })
  .superRefine((window, context) => {
    if (
      !aggregate.safeParse(window.quantity).success ||
      window.observations.some(
        (point) =>
          !quantity.safeParse(point.quantity).success || !instant.safeParse(point.at).success,
      )
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid trade observation.' });
      return;
    }
    const start = Date.parse(window.requestedStartAt);
    const end = Date.parse(window.requestedEndAt);
    const read = Date.parse(window.readAt);
    const included = window.observations.filter(
      (point) => Date.parse(point.at) > start && Date.parse(point.at) <= end,
    );
    if (
      end - start !== 86400000 ||
      start % 60000 !== 0 ||
      end % 60000 !== 0 ||
      read < end ||
      window.tokenIds[0] === window.tokenIds[1] ||
      window.pages > window.pageLimit ||
      window.observations.length > window.pages * window.pageSize ||
      new Set(window.observations.map((point) => point.id)).size !== window.observations.length ||
      window.observations.some(
        (point, index) =>
          !window.tokenIds.includes(point.tokenId) ||
          Date.parse(point.at) > read ||
          (index > 0 && Date.parse(point.at) > Date.parse(window.observations[index - 1]!.at)),
      ) ||
      (window.coverage === 'REACHED_START' &&
        (!window.observations.at(-1) || Date.parse(window.observations.at(-1)!.at) > start)) ||
      (window.coverage === 'SOURCE_PAGINATION_EXHAUSTED' && window.finalHasMore) ||
      included.length !== window.tradeCount ||
      units(window.quantity) !== included.reduce((sum, point) => sum + units(point.quantity), 0n)
    )
      context.addIssue({
        code: 'custom',
        message:
          'Trade volume requires matching, descending observations and complete filtered window coverage.',
      });
  });
export type PolymarketTradeWindow = z.infer<typeof PolymarketTradeWindowSchema>;
