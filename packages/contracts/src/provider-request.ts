import { CompanyLookupSchema } from './company-brief.ts';
import { z } from 'zod';
import { accountIdSchema } from './accounts.ts';
import { PolicyLookupSchema, DisclosureLookupSchema } from './public-events.ts';
import { AlphaOptionsQuerySchema } from './alpha-options.ts';
import { TaifexQuerySchema } from './taifex-options.ts';
import { BoardLookupSchema, IndexLookupSchema, TreasuryLookupSchema } from './daily-market.ts';
import { SecLookupSchema } from './filings.ts';
import { EarningsCalendarQuerySchema } from './earnings-calendar.ts';
import { MarketOverviewInputSchema } from './market-overview.ts';
import type { ReadProviderOperation } from './provider-operations.ts';

const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/i);
const limit = z.number().int().min(1).max(5000).optional();
const stock = z.strictObject({ symbol, limit });
const period = z.enum(['quarter', 'annual']).optional();
const cursor = z
  .string()
  .regex(/^[\w+=/.:~-]{1,2000}$/)
  .optional();
const optionalDates = { from: z.iso.date().optional(), to: z.iso.date().optional() };
const ordered = (v: { from?: string; to?: string }): boolean => !v.from || !v.to || v.from <= v.to;
const filter = z
  .string()
  .regex(/^[\w .,&-]{1,80}$/)
  .refine((v) => v.trim().length > 0)
  .optional();
const threshold = z
  .union([
    z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),
    z
      .string()
      .regex(/^\d{1,16}(?:\.\d{1,28})?$/)
      .refine((v) => Number(v) <= Number.MAX_SAFE_INTEGER),
  ])
  .optional();
const screen = z
  .strictObject({
    category: z.literal('filter'),
    limit,
    sector: filter,
    industry: filter,
    country: filter,
    exchange: filter,
    marketCapMoreThan: threshold,
    marketCapLowerThan: threshold,
    priceMoreThan: threshold,
    priceLowerThan: threshold,
    volumeMoreThan: threshold,
  })
  .refine(
    (v) =>
      (v.marketCapMoreThan === undefined ||
        v.marketCapLowerThan === undefined ||
        Number(v.marketCapMoreThan) < Number(v.marketCapLowerThan)) &&
      (v.priceMoreThan === undefined ||
        v.priceLowerThan === undefined ||
        Number(v.priceMoreThan) < Number(v.priceLowerThan)),
  );
const kalshiId = z
  .string()
  .regex(/^[A-Z0-9_.-]{1,200}$/)
  .refine((id) => id !== '.' && id !== '..');
const kalshi = { platform: z.literal('kalshi'), id: kalshiId, limit };
const polymarket = { platform: z.literal('polymarket'), id: z.string().regex(/^\d{1,30}$/), limit };
const depth = z.number().int().min(1).max(100).optional();

/** Exhaustive by operation. Deployment URLs, credentials and ad hoc filters never enter the adapter. */
export const ProviderRequestSchemas = {
  'market.quote': stock,
  'market.overview': MarketOverviewInputSchema,
  'market.history': z
    .strictObject({ symbol, from: z.iso.date(), to: z.iso.date(), limit })
    .refine(ordered),
  'market.news': z
    .strictObject({
      symbol: symbol.optional(),
      limit,
      page: z.number().int().min(0).max(1000).optional(),
      ...optionalDates,
    })
    .refine(ordered),
  'market.profile': stock,
  'market.filings': SecLookupSchema,
  'market.companyBrief': CompanyLookupSchema,
  'market.disclosures': DisclosureLookupSchema,
  'market.policy': PolicyLookupSchema,
  'market.alphaOptions': AlphaOptionsQuerySchema,
  'market.taifexOptions': TaifexQuerySchema,
  'market.twseStocks': BoardLookupSchema,
  'market.twseIndex': IndexLookupSchema,
  'market.parCurve': TreasuryLookupSchema,
  'market.financials': stock.extend({
    statement: z.enum(['income', 'balance', 'cashflow', 'ratios']).optional(),
    period,
  }),
  'market.analysts': stock.extend({
    kind: z.enum(['ratings', 'targets', 'estimates']).optional(),
    period,
  }),
  'market.screen': z.union([
    screen,
    z.strictObject({ category: z.enum(['active', 'gainers', 'losers']).optional(), limit }),
  ]),
  'market.earnings': EarningsCalendarQuerySchema,
  'market.options': z
    .strictObject({
      symbol,
      limit,
      ...optionalDates,
      right: z
        .string()
        .regex(/^(?:call|put)$/i)
        .optional(),
      cursor,
    })
    .refine(ordered),
  'broker.accounts': z.strictObject({}),
  'broker.snapshot': z.strictObject({ accountId: accountIdSchema }),
  'predict.markets': z.discriminatedUnion('platform', [
    z.strictObject({
      platform: kalshi.platform,
      limit,
      status: z.enum(['unopened', 'open', 'closed', 'settled']).optional(),
      cursor,
      eventId: kalshiId.optional(),
    }),
    z.strictObject({
      platform: polymarket.platform,
      limit,
      offset: z.number().int().min(0).max(100000).optional(),
      closed: z.boolean().optional(),
      slug: z
        .string()
        .regex(/^[a-z0-9-]{1,200}$/)
        .optional(),
    }),
  ]),
  'predict.detail': z.discriminatedUnion('platform', [
    z.strictObject({ ...kalshi, includeSettlement: z.boolean().optional() }),
    z.strictObject({ ...polymarket, includeSettlement: z.boolean().optional() }),
  ]),
  'predict.orderbook': z.discriminatedUnion('platform', [
    z.strictObject({ ...kalshi, depth, outcomeIndex: z.number().int().min(0).max(1) }),
    z.strictObject({ ...polymarket, depth, outcomeIndex: z.number().int().min(0).max(100) }),
  ]),
} satisfies Record<ReadProviderOperation, z.ZodType<Record<string, unknown>>>;
