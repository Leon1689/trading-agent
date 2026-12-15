import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { z } from 'zod';
import { AllocationDraftInputSchema } from './strategy-allocation.ts';
const id = z.string().min(1).max(160);
const account = IbkrPaperAccountIdSchema;
const revision = z.number().int().positive().safe();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const time = z.iso.datetime({ offset: true });
const money = z.string().regex(/^-?(0|[1-9]\d{0,36})$/);
const qty = z.number().int().safe();
export const AllocationFundingInputSchema = AllocationDraftInputSchema.extend({
  accountId: account,
  selectionRevision: revision,
  snapshotId: id.optional(),
  record: z.strictObject({ digest, acknowledgeCoverage: z.literal(true), draftId: id }).optional(),
});
export const AllocationFundingReviewSchema = z
  .strictObject({
    planId: id,
    planRevision: revision,
    accountId: account,
    selectionRevision: revision,
    reportId: id,
    symbol: z.string().min(1).max(24),
    snapshotId: id,
    snapshotRevision: revision,
    draftId: id.nullable(),
    draftStatus: z.string().min(1).max(48).nullable(),
    status: z.enum(['BLOCKED', 'REVIEW_REQUIRED', 'RECORDED']),
    digest,
    issues: z.array(
      z.enum([
        'READ_SCOPE',
        'SOURCE',
        'TIME',
        'CURRENCY',
        'CASH',
        'FUNDS',
        'HOLDINGS',
        'OPEN_ORDERS',
        'LOCAL_ORDERS',
        'NAV',
        'PAUSE_LINE',
        'DRAFT_REQUIRED',
        'DRAFT_TERMS',
        'PREVIEW_FEES',
        'PREVIEW_REQUIRED',
        'PREVIEW_EXPIRED',
        'PLAN_STALE',
        'RESERVES',
        'CONTRACT',
      ]),
    ),
    evidence: z.enum(['IBKR_READ_ONLY', 'SYNTHETIC_FIXTURE', 'UNKNOWN']),
    environment: z.enum(['PAPER', 'LIVE', 'UNKNOWN', 'LOCAL_SIM']),
    receivedAt: time.nullable(),
    asOf: time.nullable(),
    cashAsOf: time.nullable(),
    fundsAsOf: time.nullable(),
    planAsOf: time,
    orderCoverage: z.enum(['REPORTED_COMPLETE', 'LIMITED', 'UNAVAILABLE']),
    atomic: z.boolean(),
    cashMinor: money.nullable(),
    settledMinor: money.nullable(),
    availableFundsMinor: money.nullable(),
    buyingPowerMinor: money.nullable(),
    planCashMinor: money,
    planNavMinor: money,
    navMinor: money.nullable(),
    cashChangeMinor: money.nullable(),
    navChangeMinor: money.nullable(),
    pauseBelowNavMinor: money,
    existingReserveMinor: money,
    requiredMinor: money,
    spendableMinor: money.nullable(),
    residualMinor: money.nullable(),
    linePrincipalMinor: money,
    lineFeeMinor: money,
    previewFeeMinor: money.nullable(),
    draftPrincipalMinor: money.nullable(),
    positions: z
      .array(
        z.strictObject({
          symbol: z.string().max(320),
          planned: qty.nullable(),
          observed: qty.nullable(),
          matches: z.boolean(),
        }),
      )
      .max(650),
    orders: z
      .array(
        z.strictObject({
          orderId: id,
          planned: qty.nullable(),
          observed: qty.nullable(),
          matches: z.boolean(),
        }),
      )
      .max(1000),
    otherSubmitted: qty.nonnegative(),
    unresolved: qty.nonnegative(),
    previewExpiresAt: time.nullable(),
    tradingAuthority: z.literal(false),
    orderSubmitted: z.literal(false),
    liveWritesAllowed: z.literal(false),
  })
  .refine(
    (v) =>
      (v.status === 'BLOCKED') === v.issues.length > 0 &&
      (v.status === 'BLOCKED' ||
        (v.draftId !== null &&
          v.environment !== 'LIVE' &&
          v.evidence !== 'UNKNOWN' &&
          v.spendableMinor !== null &&
          v.navMinor !== null &&
          v.residualMinor !== null &&
          BigInt(v.residualMinor) >= 0n &&
          v.previewExpiresAt !== null)),
  );
export const AllocationOriginSchema = z.strictObject({
  planId: id,
  sourceReportId: id,
  accountId: account,
  symbol: z.string().min(1).max(24),
  snapshotKey: z.string().max(400),
  terms: digest,
});
export const AllocationFundingReceiptSchema = z.strictObject({
  draftId: id,
  planId: id,
  reportId: id,
  snapshotId: id,
  accountId: account,
  digest,
  recordedAt: time,
  authority: z.literal('REVIEW_ONLY'),
});
export type AllocationFundingInput = z.infer<typeof AllocationFundingInputSchema>;
export type AllocationFundingReview = z.infer<typeof AllocationFundingReviewSchema>;
export type AllocationOrigin = z.infer<typeof AllocationOriginSchema>;
export type FundingReceipt = z.infer<typeof AllocationFundingReceiptSchema>;
