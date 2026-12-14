import { z } from 'zod';

const identifier = z
  .string()
  .min(1)
  .max(160)
  .refine((value) => value.trim() === value);
const amount = z.string().regex(/^-?\d{1,34}(?:\.\d{1,8})?$/);
const unitDelta = z.string().regex(/^-?(?:0(?:\.\d{1,8})?|1(?:\.0{1,8})?)$/);

// Only a normalized observation from the fixed position can populate the reported column.
export const WheelDeltaObservationSchema = z.strictObject({
  instrumentId: identifier,
  unit: z.literal('PER_UNDERLYING_UNIT'),
  value: unitDelta,
  source: identifier,
  asOf: z.iso.datetime({ offset: true }),
});

export const WheelDeltaScenarioSchema = z.strictObject({
  currency: z.string().regex(/^[A-Z]{3}$/),
  legs: z
    .array(z.strictObject({ instrumentId: identifier, unitDelta }))
    .min(1)
    .max(1000),
});
export type WheelDeltaScenario = z.infer<typeof WheelDeltaScenarioSchema>;

export const WheelDeltaReportSchema = z.strictObject({
  basis: z.enum(['SNAPSHOT', 'SCENARIO']),
  unit: z.literal('SHARE_EQUIVALENTS'),
  accountId: identifier,
  snapshotId: identifier,
  symbol: identifier,
  currency: identifier,
  asOf: z.string().nullable(),
  mode: z.string().nullable(),
  source: z.string().nullable(),
  stockShares: amount.nullable(),
  optionDelta: amount.nullable(),
  netDelta: amount.nullable(),
  issues: z.array(
    z.enum([
      'INCOMPLETE_POSITIONS',
      'SOURCE',
      'TIME',
      'IDENTITY',
      'CONTRACT',
      'OBSERVATION',
      'SCENARIO',
    ]),
  ),
  legs: z.array(
    z.strictObject({
      instrumentId: identifier,
      right: z.enum(['CALL', 'PUT']).nullable(),
      contracts: amount.nullable(),
      multiplier: amount.nullable(),
      unitDelta: unitDelta.nullable(),
      shareDelta: amount.nullable(),
      source: identifier.nullable(),
      asOf: z.string().nullable(),
    }),
  ),
  tradingAuthority: z.literal(false),
});
export type WheelDeltaReport = z.infer<typeof WheelDeltaReportSchema>;
