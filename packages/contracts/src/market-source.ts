import { z } from 'zod';

const text = z.string().min(1).max(256).nullish();
const numeric = z.union([
  z.number().finite(),
  z
    .string()
    .regex(/^-?\d{1,30}(?:\.\d{1,30})?(?:[eE][+-]?\d{1,3})?$/)
    .refine((x) => Number.isFinite(Number(x))),
]);
const blank = z
  .string()
  .max(64)
  .refine((x) => !x.trim());
const scalar = z.union([numeric, blank]).nullish();
const unsigned = z.union([numeric.refine((x) => Number(x) >= 0), blank]).nullish();
const currency = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .nullish();
export const FmpHistoryRowSchema = z
  .object({
    date: z.iso.date(),
    symbol: text,
    volume: unsigned,
    adjClose: numeric.refine((n) => Number(n) > 0),
  })
  .catchall(z.json());
export const FmpNewsRowSchema = z
  .object({
    symbol: text,
    title: z.string().max(10000).nullish(),
    text: z.string().max(250000).nullish(),
    publisher: text,
    site: text,
    url: z.string().max(8192).nullish(),
    publishedDate: text,
  })
  .catchall(z.json());
export const FmpResearchRowSchema = z
  .object({
    symbol: text,
    currency,
    date: z.iso.date().nullish(),
    price: unsigned,
    volume: unsigned,
    marketCap: unsigned,
    reportedCurrency: currency,
  })
  .catchall(z.json());
/** Provider rows retain raw fields, while fields used by the application have concrete types. */
export const FmpQuoteRowSchema = z
  .object({
    symbol: text,
    currency,
    price: unsigned,
    volume: unsigned,
    change: scalar,
    changePercentage: scalar,
    timestamp: z.union([z.string(), z.number().finite()]).nullable().optional(),
  })
  .catchall(z.json());
export const OptionSnapshotSchema = z
  .object({
    latestQuote: z
      .object({
        bp: unsigned,
        ap: unsigned,
        t: z.union([z.string(), z.number().finite()]).nullable().optional(),
      })
      .catchall(z.json())
      .nullable()
      .optional(),
    latestTrade: z
      .object({ p: unsigned, t: z.union([z.string(), z.number().finite()]).nullish() })
      .catchall(z.json())
      .nullable()
      .optional(),
    impliedVolatility: unsigned,
    greeks: z
      .object({ delta: scalar, gamma: scalar, theta: scalar, vega: scalar, rho: scalar })
      .catchall(z.json())
      .nullable()
      .optional(),
  })
  .catchall(z.json());
export const OptionChainSourceSchema = z
  .object({
    feed: z.enum(['opra', 'indicative']).optional(),
    snapshots: z.record(z.string(), OptionSnapshotSchema),
    next_page_token: z
      .string()
      .regex(/^[\w+=/.:~-]{1,2000}$/)
      .nullable()
      .optional(),
  })
  .catchall(z.json());
