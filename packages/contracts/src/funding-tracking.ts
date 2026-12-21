import { z } from 'zod';
import { ApiScopesSchema } from './api.ts';
import { PaperAccountSchema } from './ibkr-paper.ts';
import { AllocationConfigurationSchema } from './strategy-allocation.ts';
const minor = AllocationConfigurationSchema.shape.capitalMinor;
const amount = z.string().regex(/^(?:0|-?[1-9]\d{0,40})$/);
const stamp = z.iso.datetime({ offset: true });
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.number().int().positive().safe();
const identity = z.string().min(1).max(160);
const bound = z.strictObject({ accountId: PaperAccountSchema, selectionRevision: revision });
const grant = bound.extend({ allowedScopes: ApiScopesSchema });

const request = grant.extend({
  planId: identity,
  planRevision: revision,
  trackingRevision: z.number().int().nonnegative().safe(),
});
export const TrackingReviewRequestSchema = z.discriminatedUnion('action', [
  request.extend({ action: z.literal('SET'), capitalMinor: minor, snapshotId: identity }),
  request.extend({ action: z.literal('PAUSE') }),
]);
const challengeId = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
export const TrackingConfirmSchema = grant.extend({
  challengeId,
  humanConfirmed: z.literal(true),
  acknowledgeNoTransfer: z.literal(true),
});
export const TrackingReleaseSchema = bound.extend({ challengeId });
export const TrackingReleaseResultSchema = bound.extend({ released: z.literal(true) });
const evidence = z.enum(['IBKR_PAPER_READ', 'SYNTHETIC_FIXTURE']);
const protectionOffer = z
  .strictObject({
    snapshotId: identity,
    source: evidence,
    receivedAt: stamp,
    expiresAt: stamp,
    fingerprint: digest,
  })
  .refine((v) => Date.parse(v.expiresAt) > Date.parse(v.receivedAt));
export const TrackingStatusRequestSchema = grant
  .extend({
    refresh: z.boolean(),
    useProtection: protectionOffer.optional(),
  })
  .refine((v) => !v.refresh || !v.useProtection);
const observation = z
  .strictObject({
    snapshotId: identity,
    source: evidence,
    receivedAt: stamp,
    oldestAt: stamp,
    expiresAt: stamp,
    netMinor: amount,
    cashMinor: amount,
    settledMinor: amount,
    availableMinor: amount,
    freeMinor: amount,
    grossMinor: amount,
  })
  .refine(
    (v) =>
      Date.parse(v.oldestAt) <= Date.parse(v.receivedAt) &&
      Date.parse(v.receivedAt) < Date.parse(v.expiresAt),
  );
const changes = z.strictObject({
  netMinor: amount,
  cashMinor: amount,
  settledMinor: amount,
  availableMinor: amount,
  freeMinor: amount,
});
const rules = z.strictObject({
  currency: z.literal('USD'),
  environment: z.literal('PAPER'),
  automaticOrders: z.literal(false),
  orderSubmitted: z.literal(false),
  moneyTransferred: z.literal(false),
  tradingAuthority: z.literal(false),
});
export const TrackingDecisionSchema = rules
  .extend({
    accountId: PaperAccountSchema,
    planId: identity,
    planRevision: revision,
    trackingRevision: z.number().int().nonnegative().safe(),
    action: z.enum(['START', 'ADJUST', 'RESUME', 'REVIEW', 'PAUSE']),
    beforeMinor: amount,
    capitalMinor: minor,
    capitalChangeMinor: amount,
    planCapitalMinor: minor,
    planWillPause: z.boolean(),
    configuration: AllocationConfigurationSchema,
    planAsOf: stamp.nullable(),
    planNavMinor: amount.nullable(),
    requiredCashMinor: amount.nullable(),
    observation: observation.nullable(),
    accountChanges: changes.nullable(),
    funds: z
      .array(z.strictObject({ strategyVersionId: identity, amountMinor: amount }))
      .min(1)
      .max(20),
    unallocatedMinor: amount,
  })
  .refine((v) => {
    if (
      v.configuration.accountId !== v.accountId ||
      v.configuration.capitalMinor !== v.capitalMinor ||
      v.funds.length !== v.configuration.sleeves.length ||
      v.planWillPause !== (v.action !== 'PAUSE' && v.capitalMinor !== v.planCapitalMinor) ||
      BigInt(v.capitalMinor) - BigInt(v.beforeMinor) !== BigInt(v.capitalChangeMinor)
    )
      return false;
    if ((v.action === 'PAUSE') !== (v.observation === null) || (!v.observation && v.accountChanges))
      return false;
    if (v.action === 'PAUSE' && (v.beforeMinor !== v.capitalMinor || v.trackingRevision === 0))
      return false;
    if (
      (v.action === 'PAUSE') !== (v.planAsOf === null) ||
      (v.action === 'PAUSE') !== (v.planNavMinor === null) ||
      (v.action === 'PAUSE') !== (v.requiredCashMinor === null)
    )
      return false;
    if (
      v.requiredCashMinor &&
      v.observation &&
      (BigInt(v.requiredCashMinor) < 0n ||
        BigInt(v.requiredCashMinor) > BigInt(v.observation.freeMinor))
    )
      return false;
    let left = BigInt(v.capitalMinor);
    for (const [i, s] of v.configuration.sleeves.entries()) {
      const item = v.funds[i];
      const x = (BigInt(v.capitalMinor) * BigInt(s.weightBps)) / 10000n;
      if (!item || item.strategyVersionId !== s.strategyVersionId || BigInt(item.amountMinor) !== x)
        return false;
      left -= x;
    }
    return BigInt(v.unallocatedMinor) === left;
  });
export const TrackingRecordSchema = z
  .strictObject({
    accountId: PaperAccountSchema,
    revision,
    phase: z.enum(['ACTIVE', 'PAUSED']),
    reviewedAt: stamp,
    decision: TrackingDecisionSchema,
    requiredScopes: ApiScopesSchema,
    readRevision: z.number().int().nonnegative().safe(),
    sourceKey: digest,
    configurationHash: digest,
    previousHash: digest.nullable(),
    hash: digest,
  })
  .refine(
    (r) =>
      r.decision.accountId === r.accountId &&
      r.decision.trackingRevision + 1 === r.revision &&
      (r.phase === 'PAUSED') === (r.decision.action === 'PAUSE') &&
      (r.revision === 1) === (r.previousHash === null),
  );
const summary = z.strictObject({
  revision,
  action: TrackingDecisionSchema.shape.action,
  reviewedAt: stamp,
  capitalMinor: minor,
  capitalChangeMinor: amount,
  observation: observation.nullable(),
  accountChanges: changes.nullable(),
});
const plan = z.strictObject({
  id: identity,
  revision,
  name: z.string().min(1).max(100),
  capitalMinor: minor,
  state: z.enum(['ACTIVE', 'PAUSED']),
  asOf: stamp.nullable(),
});
export const TrackingStatusSchema = bound
  .extend({
    plan: plan.nullable(),
    protectionOffer: protectionOffer.optional(),
    phase: z.enum(['NO_PLAN', 'NOT_TRACKED', 'ACTIVE', 'PAUSED', 'REVIEW_REQUIRED']),
    trackingRevision: z.number().int().nonnegative().safe(),
    observation: observation.nullable(),
    issues: z.array(z.string().regex(/^[A-Z_]{1,80}$/)).max(40),
    lastDecision: TrackingDecisionSchema.nullable(),
    history: z.array(summary).max(30),
    historyTruncated: z.boolean(),
    orderSubmitted: z.literal(false),
    moneyTransferred: z.literal(false),
    tradingAuthority: z.literal(false),
  })
  .refine((r) => {
    if (
      (r.protectionOffer &&
        (r.plan?.state !== 'ACTIVE' ||
          r.observation ||
          r.issues.length !== 1 ||
          r.issues[0] !== 'TRACKING_READ_CHANGED')) ||
      (r.phase === 'NO_PLAN') !== (r.plan === null) ||
      (r.trackingRevision === 0) !== (r.lastDecision === null)
    )
      return false;
    if (r.trackingRevision > 0 !== r.history.length > 0) return false;
    if (r.history.length && r.history[0]?.revision !== r.trackingRevision) return false;
    if (
      r.lastDecision &&
      (r.lastDecision.accountId !== r.accountId || r.lastDecision.planId !== r.plan?.id)
    )
      return false;
    return (
      r.history.every((entry, i) => entry.revision === r.trackingRevision - i) &&
      r.historyTruncated === r.trackingRevision > r.history.length
    );
  });
export const TrackingChallengeSchema = bound
  .extend({ challengeId, expiresAt: stamp, decision: TrackingDecisionSchema })
  .refine(
    (r) =>
      r.decision.accountId === r.accountId &&
      (!r.decision.observation ||
        Date.parse(r.expiresAt) <= Date.parse(r.decision.observation.expiresAt)),
  );
export type TrackingReviewRequest = z.infer<typeof TrackingReviewRequestSchema>;
export type TrackingStatusRequest = z.infer<typeof TrackingStatusRequestSchema>;
export type TrackingConfirm = z.infer<typeof TrackingConfirmSchema>;
export type TrackingRelease = z.infer<typeof TrackingReleaseSchema>;
export type TrackingChallenge = z.infer<typeof TrackingChallengeSchema>;
export type TrackingStatus = z.infer<typeof TrackingStatusSchema>;
export type TrackingProtectionOffer = z.infer<typeof protectionOffer>;
export type TrackingObservation = z.infer<typeof observation>;
export type TrackingRecord = z.infer<typeof TrackingRecordSchema>;
export type TrackingDecision = z.infer<typeof TrackingDecisionSchema>;
export function matchesProtectionOffer(
  status: TrackingStatus,
  offer: TrackingProtectionOffer,
): boolean {
  const observed = status.observation;
  return (
    !status.issues.length &&
    status.plan?.state === 'ACTIVE' &&
    observed?.snapshotId === offer.snapshotId &&
    observed.source === offer.source &&
    observed.receivedAt === offer.receivedAt &&
    observed.expiresAt === offer.expiresAt
  );
}
