import { z } from 'zod';

export const StrategyClarificationSchema = z.strictObject({
  previous: z.array(z.string().trim().min(1).max(2000)).max(11),
  acceptedReview: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});

const field = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,47}$/);
const turn = z.number().int().min(1).max(12);
export const StrategyParameterOriginsSchema = z.record(
  field,
  z.strictObject({
    source: z.enum(['USER_INPUT', 'USER_TEXT', 'MODEL', 'PROPOSED', 'DEFAULT', 'DERIVED']),
    turn: turn.optional(),
    quote: z.string().min(1).max(500).optional(),
    calculation: z
      .enum([
        'YEARS_TO_MONTHS',
        'PERCENT_TO_RATIO',
        'RISK_LABEL',
        'CURRENCY_LABEL',
        'MANUAL_REVIEW_ZONE',
      ])
      .optional(),
  }),
);
export const StrategyReviewSchema = z.strictObject({
  requests: z
    .array(z.strictObject({ turn, text: z.string().min(1).max(500) }))
    .max(12)
    .optional(),
  issues: z
    .array(
      z.strictObject({
        code: z.enum(['UNRECOGNIZED', 'DUPLICATE', 'INVALID', 'TOO_LONG']),
        turn,
        text: z.string().max(500),
      }),
    )
    .max(80),
  digest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
  accepted: z.boolean(),
  count: turn,
  defaults: z.strictObject({ timezone: z.literal('UTC').optional() }),
});
