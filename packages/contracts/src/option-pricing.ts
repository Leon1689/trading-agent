import { z } from 'zod';

function numeric(
  min: number,
  max: number,
): z.ZodPipe<
  z.ZodPipe<
    z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>,
    z.ZodTransform<number, string | number>
  >,
  z.ZodNumber
> {
  return z
    .union([z.number(), z.string().trim().min(1)])
    .transform((value) => Number(value))
    .pipe(z.number().finite().min(min).max(max));
}
const economics = {
  right: z.enum(['CALL', 'PUT']),
  spot: numeric(1e-8, 1e9),
  strike: numeric(1e-8, 1e9),
  timeYears: numeric(0, 50),
  rate: numeric(-2, 2),
  dividendYield: numeric(-2, 2),
  discreteDividends: z.array(z.never()).max(0).optional(),
};
const model = <T extends z.ZodRawShape>(fields: T): ModelSchema<T> =>
  z.discriminatedUnion('model', [
    z.strictObject({
      ...economics,
      ...fields,
      model: z.literal('BLACK_SCHOLES'),
      steps: numeric(3, 2000).refine(Number.isInteger).optional(),
      exerciseStyle: z.literal('EUROPEAN').optional(),
    }),
    z.strictObject({
      ...economics,
      ...fields,
      model: z.literal('CRR'),
      steps: numeric(3, 2000).refine(Number.isInteger),
      exerciseStyle: z.literal('AMERICAN').optional(),
    }),
  ]);
export const OptionPriceInputSchema = model({ volatility: numeric(0, 5) });
export const ImpliedVolatilityInputSchema = model({
  volatility: numeric(0, 5).optional(),
  targetPrice: numeric(0, 1e9),
  minVol: numeric(1e-8, 5),
  maxVol: numeric(1e-8, 5),
  tolerance: numeric(1e-12, 1),
  maxIterations: numeric(1, 200).refine(Number.isInteger),
}).refine((input) => input.minVol < input.maxVol, 'minVol must be less than maxVol');
export const OptionScenarioInputSchema = z.strictObject({
  option: OptionPriceInputSchema,
  signedContracts: numeric(-1000000, 1000000).refine(Number.isInteger),
  multiplier: numeric(1, 1000000).refine(Number.isInteger),
  shocks: z
    .array(
      z.strictObject({
        spotChangePct: numeric(-0.999999, 100),
        volatilityChange: numeric(-5, 5),
        daysElapsed: numeric(0, 18250),
      }),
    )
    .max(100),
});

export type OptionPriceInput = z.output<typeof OptionPriceInputSchema>;
export type PricingValidation<T> = { success: true; data: T } | { success: false; message: string };

function validate<T>(schema: z.ZodType<T>, input: unknown): PricingValidation<T> {
  const result = schema.safeParse(input);
  if (result.success) return { success: true, data: result.data };
  return {
    success: false,
    message: result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; '),
  };
}
export const validateOptionPrice = (
  input: unknown,
): PricingValidation<z.output<typeof OptionPriceInputSchema>> =>
  validate(OptionPriceInputSchema, input);
export const validateImpliedVolatility = (
  input: unknown,
): PricingValidation<z.output<typeof ImpliedVolatilityInputSchema>> =>
  validate(ImpliedVolatilityInputSchema, input);
export const validateOptionScenario = (
  input: unknown,
): PricingValidation<z.output<typeof OptionScenarioInputSchema>> =>
  validate(OptionScenarioInputSchema, input);

type ModelSchema<T extends z.ZodRawShape> = z.ZodDiscriminatedUnion<
  [
    ReturnType<
      typeof z.strictObject<
        typeof economics &
          T & {
            model: z.ZodLiteral<'BLACK_SCHOLES'>;
            steps: z.ZodOptional<ReturnType<typeof numeric>>;
            exerciseStyle: z.ZodOptional<z.ZodLiteral<'EUROPEAN'>>;
          }
      >
    >,
    ReturnType<
      typeof z.strictObject<
        typeof economics &
          T & {
            model: z.ZodLiteral<'CRR'>;
            steps: ReturnType<typeof numeric>;
            exerciseStyle: z.ZodOptional<z.ZodLiteral<'AMERICAN'>>;
          }
      >
    >,
  ],
  'model'
>;
