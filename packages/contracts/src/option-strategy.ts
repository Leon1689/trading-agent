import { z } from 'zod';
const base = z.object({
  side: z.enum(['BUY', 'SELL']),
  quantity: z.number().int().min(1).max(1000000),
  entryPrice: z.number().finite().min(0).max(1e6),
});
const valuationBase = {
  spot: z.number().finite().min(1e-8).max(1e9),
  timeYears: z.number().finite().min(0).max(50),
  rate: z.number().finite().min(-2).max(2),
  dividendYield: z.number().finite().min(-2).max(2),
};
export const OptionStrategyInputSchema = z
  .object({
    currency: z.literal('USD'),
    underlying: z.string().regex(/^[A-Z0-9.-]{1,24}$/),
    totalFees: z.number().finite().min(0).max(1e8),
    legs: z
      .array(
        z.discriminatedUnion('assetClass', [
          base.extend({ assetClass: z.literal('STOCK') }).strict(),
          base
            .extend({
              assetClass: z.literal('OPTION'),
              right: z.enum(['CALL', 'PUT']),
              strike: z.number().finite().min(0.0001).max(1e6),
              expiration: z.iso.date(),
              multiplier: z.number().int().min(1).max(10000),
              standardDeliverableVerified: z.literal(true),
              volatility: z.number().finite().min(0).max(5).optional(),
            })
            .strict(),
        ]),
      )
      .min(1)
      .max(16),
    valuation: z
      .discriminatedUnion('model', [
        z.object({ ...valuationBase, model: z.literal('BLACK_SCHOLES') }).strict(),
        z
          .object({
            ...valuationBase,
            model: z.literal('CRR'),
            steps: z.number().int().min(3).max(200),
          })
          .strict(),
      ])
      .optional(),
    maxSpot: z.number().finite().min(0).max(1e7).optional(),
  })
  .strict();
export function validateOptionStrategy(
  input: unknown,
):
  | { success: true; data: z.output<typeof OptionStrategyInputSchema> }
  | { success: false; code: string; message: string } {
  const result = OptionStrategyInputSchema.safeParse(input);
  if (result.success) return { success: true as const, data: result.data };
  const issue = result.error.issues[0];
  return {
    success: false as const,
    code: issue?.path.some((part) =>
      ['right', 'expiration', 'standardDeliverableVerified'].includes(String(part)),
    )
      ? 'UNVERIFIED_CONTRACT'
      : 'INVALID_STRATEGY',
    message: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
  };
}
