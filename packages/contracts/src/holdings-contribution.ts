import { DailyDetailsSchema } from './daily-attribution.ts';
import { z } from 'zod';
import { ApiScopesSchema } from './api.ts';

const id = z.string().trim().min(1).max(160);
const currency = z.string().regex(/^[A-Z]{3}$/);
const cents = z.string().regex(/^(?:0|-?[1-9]\d{0,17})$/);
const instant = z.iso.datetime({ offset: true });
export const HoldingsContributionInputSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    dailyDetails: DailyDetailsSchema.optional(),
    accountId: z.string().regex(/^[A-Za-z0-9-]{1,40}$/),
    snapshotId: id,
    sourceId: id,
    sourceDescription: z.string().trim().min(1).max(1000),
    sourceObservedAt: instant,
    periodStartAt: instant,
    periodEndAt: instant,
    timeZone: z
      .string()
      .min(1)
      .max(80)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value }).format(0);
          return true;
        } catch {
          return false;
        }
      }, 'Unknown time zone.'),
    basis: z.literal('NET_PERIOD_PNL_INCLUDING_INCOME_AND_FEES'),
    rows: z
      .array(
        z.strictObject({
          instrumentId: id,
          symbol: z.string().trim().min(1).max(80),
          currency,
          positionStatus: z.enum(['HELD_AT_SNAPSHOT', 'CLOSED_DURING_PERIOD']),
          netPnlCents: cents.nullable(),
        }),
      )
      .max(2000),
    totals: z
      .array(z.strictObject({ currency, totalNetPnlCents: cents.nullable() }))
      .min(1)
      .max(50),
  })
  .superRefine((value, context) => {
    const start = Date.parse(value.periodStartAt);
    const end = Date.parse(value.periodEndAt);
    if (end <= start || end - start > 31 * 86_400_000 || Date.parse(value.sourceObservedAt) < end)
      context.addIssue({
        code: 'custom',
        message:
          'Explicit period must be positive, at most 31 days, and precede source observation.',
      });
    const currencies = new Set(value.totals.map((row) => row.currency));
    if (
      currencies.size !== value.totals.length ||
      new Set(value.rows.map((row) => row.instrumentId)).size !== value.rows.length ||
      value.rows.some((row) => !currencies.has(row.currency))
    )
      context.addIssue({
        code: 'custom',
        message: 'Duplicate identity/currency or missing currency total.',
      });
  });
export type HoldingsContributionInput = z.infer<typeof HoldingsContributionInputSchema>;
export const HoldingsContributionRequestSchema = z.strictObject({
  accountId: z.string().regex(/^[A-Za-z0-9-]{1,40}$/),
  revision: z.number().int().positive().safe(),
  allowedScopes: ApiScopesSchema,
  evidence: HoldingsContributionInputSchema,
});
export type HoldingsContributionRequest = z.infer<typeof HoldingsContributionRequestSchema>;
export const HoldingsContributionRecordSchema = z.strictObject({
  authority: z.literal('HUMAN_IMPORTED_UNVERIFIED'),
  sourceReportId: id,
  sourceReportRevision: z.number().int().positive().safe(),
  snapshotRevision: z.number().int().positive().safe(),
  evidenceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  importedAt: instant,
  evidence: HoldingsContributionInputSchema,
});
export type HoldingsContributionRecord = z.infer<typeof HoldingsContributionRecordSchema>;
export const HoldingsContributionSummarySchema = z
  .array(
    z.strictObject({
      currency,
      knownPositionPnlCents: z.string().regex(/^-?\d{1,40}$/),
      reportedTotalPnlCents: cents.nullable(),
      unallocatedPnlCents: z
        .string()
        .regex(/^-?\d{1,40}$/)
        .nullable(),
      unknownRows: z.number().int().nonnegative(),
      missingPositionIds: z.array(id),
      arithmeticMatched: z.boolean(),
    }),
  )
  .max(50);
export const HoldingsContributionVersionsSchema = z
  .array(
    z.strictObject({
      id,
      importedAt: instant,
      sourceId: id,
    }),
  )
  .max(50);
export const HoldingsContributionIndexSchema = z.object({
  revision: z.number().int().positive().safe(),
  versions: HoldingsContributionVersionsSchema,
});
