import { z } from 'zod';
const symbol = z.string().regex(/^[A-Z0-9.\-]{1,24}$/);
const weights = z.record(symbol, z.number().finite().min(0).max(1));
export const savePortfolioSchema = z
  .object({
    id: z.string().min(1).max(160).optional(),
    revision: z.number().int().positive().optional(),
    name: z.string().min(1).max(300),
    weights,
    note: z.string().max(20_000).optional(),
  })
  .strict()
  .refine((input) => input.id === undefined || input.revision !== undefined);
export const liveBacktestSchema = z
  .object({
    initialCapital: z.number().finite().min(0.01).max(1e12),
    weights,
    from: z.iso.date(),
    to: z.iso.date(),
    rebalance: z.enum(['MONTHLY', 'ANNUAL', 'NONE']),
    costBps: z.number().finite().min(0).max(1000),
    annualRiskFreeRate: z.number().finite().min(-0.99).max(2),
    periodsPerYear: z.number().finite().min(1).max(366),
    benchmarkSymbol: symbol.optional(),
    series: z.record(z.string(), z.json()).optional(),
    seriesKind: z.literal('ADJUSTED_TOTAL_RETURN').optional(),
    dataFrequency: z.enum(['DAILY', 'ANNUAL']).optional(),
  })
  .strict()
  .refine((input) => input.from <= input.to);
export const portfolioIdSchema = z.string().min(1).max(160);
