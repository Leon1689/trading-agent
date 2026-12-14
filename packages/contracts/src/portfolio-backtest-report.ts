import { z } from 'zod';
const number = z.number().finite();
const point = z.object({ date: z.iso.date(), equity: number.positive(), cash: number.optional() });
export const PortfolioBacktestReportSchema = z.object({
  calculationVersion: z.string().min(1),
  metrics: z.object({ initialCapital: number.positive(), finalValue: number.positive() }),
  equityCurve: z.array(point).min(2).max(20000),
  totalCosts: number.nonnegative(),
  trades: z
    .array(
      z.strictObject({
        date: z.iso.date(),
        symbol: z.string().regex(/^[A-Z0-9.\-]{1,24}$/),
        notional: number,
        adjustedUnits: number,
        fee: number.nonnegative(),
        reason: z.enum(['INITIAL_ALLOCATION', 'MONTHLY', 'ANNUAL']),
      }),
    )
    .max(600000),
  assumptions: z.object({
    weights: z.record(z.string(), number.min(0).max(1)),
    rebalance: z.enum(['MONTHLY', 'ANNUAL', 'NONE']),
    frequency: z.enum(['DAILY', 'ANNUAL']),
    seriesKind: z.literal('ADJUSTED_TOTAL_RETURN'),
    costBps: number.nonnegative(),
    annualRiskFreeRate: number,
    periodsPerYear: number.positive(),
    cashAnnualYield: number,
    executionTiming: z.string(),
    dividends: z.string(),
    costs: z.string(),
    units: z.string(),
    calendarVerification: z.string(),
    taxes: z.string(),
  }),
});
export type PortfolioBacktestReport = z.infer<typeof PortfolioBacktestReportSchema>;
