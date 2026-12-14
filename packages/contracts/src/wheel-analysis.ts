import { z } from 'zod';
const name = z
  .string()
  .min(1)
  .max(120)
  .refine((id) => id === id.trim());
const ticker = z.string().trim().min(1).max(120).toUpperCase();
const decimal = z
  .union([z.string(), z.number().finite()])
  .refine(
    (value) => /^-?\d+(?:\.\d{1,6})?$/.test(String(value)),
    'Expected exact decimal, up to six places',
  );
const count = z
  .union([z.string().regex(/^\d{1,7}$/), z.number()])
  .transform(Number)
  .pipe(z.number().int().min(1).max(1000000));
const optionalDecimal = decimal.nullish();
const risk = z.union([z.boolean(), z.enum(['PASS', 'FAIL', 'UNKNOWN'])]).nullish();
const contract = z
  .object({
    id: name,
    strategy: z.enum(['CC', 'CSP']),
    symbol: ticker,
    currency: z.string().max(8).nullish(),
    contracts: count.nullish(),
    multiplier: count.nullish(),
    strike: optionalDecimal,
    standardDeliverableVerified: z.boolean().nullish(),
    expectedPremium: optionalDecimal,
  })
  .strict();
export const WheelInputSchema = z
  .object({
    strategy: z.enum(['CC', 'CSP']),
    symbol: ticker,
    currency: z.string().min(1).max(8),
    position: z
      .object({
        shares: optionalDecimal,
        nominalCost: optionalDecimal,
        netPremium: optionalDecimal,
        confirmed: z.boolean().nullish(),
      })
      .strict()
      .nullish(),
    candidates: z.array(contract).max(1000).nullish(),
    existingObligations: z.array(contract).max(1000).nullish(),
    stockReservations: z
      .array(z.object({ id: name, symbol: ticker, shares: optionalDecimal }).strict())
      .max(1000)
      .nullish(),
    cash: z
      .object({
        amount: optionalDecimal,
        basis: z.string().max(80).nullish(),
        confirmed: z.boolean().nullish(),
        settledOnlyConfirmed: z.boolean().nullish(),
        deductedReserves: z
          .array(
            z
              .object({
                obligationId: name,
                currency: z.string().regex(/^[A-Z]{3}$/),
                amount: decimal,
              })
              .strict(),
          )
          .max(1000)
          .nullish(),
      })
      .strict()
      .nullish(),
    cashBuffer: optionalDecimal,
    estimatedFees: optionalDecimal,
    dataQuality: z
      .object({
        fresh: z.boolean().nullish(),
        asOf: z.iso.datetime({ offset: true }).nullish(),
        checkedAt: z.iso.datetime({ offset: true }).nullish(),
        maxAgeMs: z.number().int().positive().safe().nullish(),
        reconciled: z.boolean().nullish(),
        complete: z.boolean().nullish(),
      })
      .strict()
      .nullish(),
    riskChecks: z
      .object({
        willingToTakeAssignment: risk,
        batchPolicyConfirmed: z.boolean().nullish(),
        liquidity: risk,
        eventRisk: risk,
        concentration: risk,
      })
      .strict()
      .nullish(),
  })
  .strict();
export function validateWheelInput(
  input: unknown,
):
  { success: true; data: z.output<typeof WheelInputSchema> } | { success: false; message: string } {
  const parsed = WheelInputSchema.safeParse(input);
  if (parsed.success) return { success: true as const, data: parsed.data };
  return {
    success: false as const,
    message: parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; '),
  };
}
