import { z } from 'zod';
const scale = 10n ** 28n;
function numericText(value: number | string): string {
  if (typeof value === 'string') return value;
  const text = String(value);
  if (!text.includes('e')) return text;
  const [mantissa, exponent] = text.split('e');
  const [whole, fraction = ''] = mantissa!.split('.');
  const digits = whole! + fraction;
  const point = whole!.length + Number(exponent);
  return point <= 0
    ? '0.' + '0'.repeat(-point) + digits
    : point >= digits.length
      ? digits + '0'.repeat(point - digits.length)
      : digits.slice(0, point) + '.' + digits.slice(point);
}
function units(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole!) * scale + BigInt(fraction.padEnd(28, '0'));
}
const decimal = z
  .union([z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER), z.string().max(50)])
  .transform(numericText)
  .pipe(z.string().regex(/^(?:0|[1-9]\d{0,12})(?:\.\d{1,28})?$/))
  .transform((value) =>
    value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value,
  );
export const BookPriceSchema = decimal.refine((value) => units(value) <= scale);
export const BookQuantitySchema = decimal.refine(
  (value) => units(value) <= 1_000_000_000_000n * scale,
);
const pair = z.tuple([BookPriceSchema, BookQuantitySchema]);
export const KalshiBookSchema = z.object({
  orderbook_fp: z.object({
    yes_dollars: z.array(pair).max(10000),
    no_dollars: z.array(pair).max(10000),
  }),
});
const row = z.object({ price: BookPriceSchema, size: BookQuantitySchema });
export const PolymarketBookSchema = z.object({
  asset_id: z
    .union([z.string().min(1).max(102), z.number().int().nonnegative().safe()])
    .transform(String),
  market: z.string().min(1).max(200),
  bids: z.array(row).max(10000),
  asks: z.array(row).max(10000),
  timestamp: z.unknown().optional(),
  min_order_size: BookQuantitySchema.nullable().optional(),
  tick_size: BookPriceSchema.nullable().optional(),
});
const level = z.object({
  price: BookPriceSchema,
  quantity: BookQuantitySchema.refine((value) => units(value) > 0n),
});
const aggregateQuantity = z.string().regex(/^(?:0|[1-9]\d{0,16})(?:\.\d{1,28})?$/);
const aggregateNotional = z.string().regex(/^(?:0|[1-9]\d{0,16})(?:\.\d{1,56})?$/);
const sideLiquidity = z
  .object({ quantity: aggregateQuantity, notional: aggregateNotional })
  .strict();
function summaryMatches(
  rows: Array<{ price: string; quantity: string }>,
  summary: { quantity: string; notional: string },
): boolean {
  if (
    !aggregateQuantity.safeParse(summary.quantity).success ||
    !aggregateNotional.safeParse(summary.notional).success
  )
    return false;
  const quantity = rows.reduce((sum, row) => sum + units(row.quantity), 0n);
  const notional = rows.reduce((sum, row) => sum + units(row.price) * units(row.quantity), 0n);
  const [whole, fraction = ''] = summary.notional.split('.');
  return (
    units(summary.quantity) === quantity &&
    BigInt(whole!) * scale * scale + BigInt(fraction.padEnd(56, '0')) === notional
  );
}
/** Persisted view data is checked using the same exact decimal bounds as the source boundary. */
export const PredictionBookViewSchema = z
  .object({
    marketId: z.string().min(1),
    outcome: z.string().min(1),
    outcomeIndex: z.number().int().nonnegative(),
    bids: z.array(level).max(10000),
    asks: z.array(level).max(10000),
    bestBid: BookPriceSchema.nullable(),
    bestAsk: BookPriceSchema.nullable(),
    spread: BookPriceSchema.nullable(),
    asOf: z.iso.datetime({ offset: true }).nullable(),
    askBasis: z.enum(['BINARY_COMPLEMENT_OF_OPPOSITE_BID', 'EXPLICIT_SELL_BOOK']),
    missing: z.array(z.string()),
    minOrderSize: BookQuantitySchema.nullable().optional(),
    tickSize: BookPriceSchema.nullable().optional(),
    requestedDepth: z.number().int().min(1).max(100).nullable().optional(),
    liquidity: z.object({ bids: sideLiquidity, asks: sideLiquidity }).strict().optional(),
  })
  .refine((book) => {
    const valid = (value: unknown): value is string =>
      typeof value === 'string' && /^(?:0|[1-9]\d{0,12})(?:\.\d{1,28})?$/.test(value);
    if (
      [...book.bids, ...book.asks].some((row) => !valid(row.price) || !valid(row.quantity)) ||
      [book.bestBid, book.bestAsk, book.spread].some((value) => value !== null && !valid(value))
    )
      return false;
    if (
      book.liquidity &&
      (!summaryMatches(book.bids, book.liquidity.bids) ||
        !summaryMatches(book.asks, book.liquidity.asks))
    )
      return false;
    if (
      book.requestedDepth != null &&
      (book.bids.length > book.requestedDepth || book.asks.length > book.requestedDepth)
    )
      return false;
    const ordered = (rows: typeof book.bids, ascending: boolean): boolean =>
      rows.every((row, index) => {
        const previous = rows[index - 1];
        return (
          !previous ||
          (ascending
            ? units(row.price) > units(previous.price)
            : units(row.price) < units(previous.price))
        );
      });
    if (!ordered(book.bids, false) || !ordered(book.asks, true)) return false;
    const bid = book.bids[0]?.price ?? null;
    const ask = book.asks[0]?.price ?? null;
    if (bid !== book.bestBid || ask !== book.bestAsk) return false;
    if (bid === null || ask === null) return book.spread === null;
    return (
      units(ask) >= units(bid) &&
      book.spread !== null &&
      units(book.spread) === units(ask) - units(bid)
    );
  }, 'Book levels, best prices and spread must agree exactly.');
