import { consistentPage } from './http-parameters.ts';
import { z } from 'zod';
const identifier = z.string().min(1).max(160);
export const WatchlistInputSchema = z.strictObject({
  key: identifier,
  title: z.string().trim().min(1).max(500),
  platform: z.string().min(1).max(60).optional(),
  marketId: identifier.optional(),
  symbol: z
    .string()
    .regex(/^[A-Z0-9.-]{1,40}$/)
    .optional(),
});
export const PredictionWatchInputSchema = z.strictObject({
  platform: z.enum(['kalshi', 'polymarket']),
  marketId: z.string().min(1).max(120),
  title: z.string().trim().min(1).max(500),
});
export const WatchlistRemoveSchema = z.strictObject({
  id: identifier,
  revision: z.number().int().positive(),
});
export const WatchlistQuerySchema = z.strictObject({
  limit: z.number().int().min(1).max(1000).default(50),
  offset: z.number().int().min(0).max(1000000).default(0),
});
export const WatchlistRecordSchema = WatchlistInputSchema.extend({
  title: z.string(),
  platform: z.string().optional(),
  marketId: z.string().optional(),
  symbol: z.string().optional(),
  id: identifier,
  revision: z.number().int().positive(),
  removed: z.boolean().default(false),
  updatedAt: z.iso.datetime({ offset: true }).optional(),
}).passthrough();
export const WatchlistPageSchema = z
  .strictObject({
    items: z.array(WatchlistRecordSchema),
    total: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
    offset: z.number().int().nonnegative(),
    hasMore: z.boolean(),
  })
  .refine(consistentPage);
