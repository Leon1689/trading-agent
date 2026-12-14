import { z } from 'zod';
const finite = z.number().finite();
export const RuleBacktestReportSchema = z
  .object({
    mode: z.literal('HISTORICAL_RULE_REPLAY'),
    submitted: z.literal(false),
    range: z.object({ from: z.iso.date(), to: z.iso.date() }),
    metrics: z.record(z.string(), finite.nullable()),
    fills: z
      .array(
        z
          .object({
            date: z.iso.date(),
            executedAt: z.iso.datetime({ offset: true }).nullable(),
            signalAt: z.iso.datetime({ offset: true }),
            action: z.enum(['BUY', 'SELL']),
            positionEffect: z.enum(['OPEN', 'CLOSE']),
            symbol: z.string(),
            quantity: finite.positive(),
            price: finite.positive(),
            notional: finite,
            fee: finite.nonnegative(),
            reason: z.string(),
            eventIds: z.array(z.string()),
            executionWindow: z
              .object({
                from: z.iso.datetime({ offset: true }),
                to: z.iso.datetime({ offset: true }),
              })
              .optional(),
          })
          .passthrough(),
      )
      .max(100000),
    trades: z.array(z.object({ date: z.iso.date(), pnl: finite })).max(100000),
    assumptions: z
      .object({
        priceBasis: z.string(),
        calendar: z.string(),
        timezone: z.string(),
        shareMode: z.enum(['WHOLE', 'FRACTIONAL']),
        endPosition: z.string(),
        costs: z.string(),
        sourceAuthority: z.string(),
        intrabarTiming: z.string(),
      })
      .passthrough(),
  })
  .passthrough();
