import { z } from 'zod';
import { WheelRollReviewSchema } from './wheel-roll.ts';

const text = z.string().min(1).max(160);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const amount = z.string().regex(/^-?(?:0|[1-9]\d{0,35})$/);
const scalar = z
  .union([z.string().max(128), z.number().finite()])
  .nullable()
  .optional();
export const WheelRollCashInputSchema = WheelRollReviewSchema.extend({
  snapshotId: text,
  snapshotRevision: z.number().int().positive(),
  priceUnit: z.literal('PER_UNDERLYING_UNIT'),
  commissionUnit: z.literal('PER_EXECUTION_TOTAL'),
  commissionCurrency: z.literal('USD'),
  semanticsConfirmed: z.literal(true),
});
export const WheelRollCashSnapshotSchema = z.object({
  id: text,
  revision: z.number().int().positive(),
  immutable: z.literal(true),
  accountId: text,
  source: z.string().min(1).max(512),
  mode: z.enum(['live', 'synthetic']),
  inputAuthority: z.string().min(1).max(80),
  asOf: z.iso.datetime({ offset: true }).nullable(),
  receivedAt: z.iso.datetime({ offset: true }),
  data: z.object({
    accountId: text,
    executions: z
      .array(
        z.object({
          executionId: z.string().max(160).nullable().optional(),
          accountId: z.string().nullable().optional(),
          orderRef: z.string().nullable().optional(),
          instrumentId: z.string().nullable().optional(),
          side: z.string().nullable().optional(),
          currency: z.string().nullable().optional(),
          quantity: scalar,
          price: scalar,
          commission: scalar,
          netAmount: scalar,
          asOf: z.string().nullable().optional(),
        }),
      )
      .max(1000)
      .nullable(),
  }),
});
const history = z.strictObject({
  scope: z.literal('REGISTERED_SAME_SOURCE'),
  checkedAt: z.iso.datetime(),
  items: z
    .array(
      z.strictObject({
        executionId: text,
        status: z.enum(['NOT_REGISTERED', 'CONSISTENT', 'HUMAN_SELECTED', 'UNRESOLVED']),
        reason: z.enum([
          'NO_REGISTERED_HISTORY',
          'MATCHING_REGISTERED_FACTS',
          'CURRENT_HUMAN_SELECTION',
          'AMBIGUOUS_NAMESPACE',
          'MISSING_FROM_SNAPSHOT',
          'UNREGISTERED_VARIANT',
          'CONFLICT_WITHOUT_CURRENT_SELECTION',
          'DIFFERENT_SELECTED_VARIANT',
        ]),
        observations: z
          .array(
            z.strictObject({
              key: hash,
              revision: z.number().int().positive(),
              namespace: z.string().min(1).max(180),
              variants: z.number().int().positive().max(100),
              resolutionRevision: z.number().int().positive().nullable(),
              selectedFingerprint: hash.nullable(),
            }),
          )
          .max(1000),
      }),
    )
    .max(2000),
});
const leg = z.strictObject({
  orderId: text,
  history: history.optional(),
  status: z.enum(['MATCHED_OBSERVED_FILLS', 'UNRESOLVED']),
  observedQuantity: z.number().int().nonnegative().nullable(),
  matchedQuantity: z.number().int().nonnegative(),
  grossCents: amount.nullable(),
  feesCents: amount.nullable(),
  netCashCents: amount.nullable(),
  issues: z.array(z.string()).max(1001),
  rows: z
    .array(
      z.strictObject({
        executionId: text,
        rowIndexes: z.array(z.number().int().nonnegative()).min(1).max(1000),
        quantity: z.string(),
        price: z.string(),
        commission: z.string(),
        asOf: z.iso.datetime({ offset: true }),
        grossCents: amount,
        feesCents: amount,
        netCashCents: amount,
        sourceNetAmount: z.union([z.string(), z.number().finite(), z.null()]),
      }),
    )
    .max(1000),
});
export const WheelRollCashReportSchema = z.strictObject({
  rollId: text,
  rollRevision: z.number().int().positive(),
  observationHash: hash,
  snapshot: z.strictObject({
    id: text,
    revision: z.number().int().positive(),
    hash,
    source: z.string(),
    mode: z.enum(['live', 'synthetic']),
    inputAuthority: z.string(),
    asOf: z.iso.datetime({ offset: true }).nullable(),
    receivedAt: z.iso.datetime({ offset: true }),
  }),
  semantics: WheelRollCashInputSchema.pick({
    priceUnit: true,
    commissionUnit: true,
    commissionCurrency: true,
    semanticsConfirmed: true,
  }),
  authority: z.literal('HUMAN_DECLARED_SOURCE_SEMANTICS'),
  close: leg,
  open: leg,
  observedFeesCents: amount.nullable(),
  observedNetCashCents: amount.nullable(),
  finalSettlementVerified: z.literal(false),
  ledgerUpdated: z.literal(false),
  executionAuthorized: z.literal(false),
});
export type WheelRollCashInput = z.infer<typeof WheelRollCashInputSchema>;
export type WheelRollCashSnapshot = z.infer<typeof WheelRollCashSnapshotSchema>;
export type WheelRollCashReport = z.infer<typeof WheelRollCashReportSchema>;
