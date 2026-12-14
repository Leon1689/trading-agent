import {
  TrackingStatusRequestSchema,
  TrackingStatusSchema,
  TrackingReviewRequestSchema,
  TrackingChallengeSchema,
  TrackingRecordSchema,
  TrackingConfirmSchema,
  TrackingReleaseSchema,
} from '../../contracts/src/funding-tracking.ts';
import type {
  TrackingChallenge,
  TrackingRecord,
  TrackingReviewRequest,
  TrackingStatus,
} from '../../contracts/src/funding-tracking.ts';
import {
  freezeTracking,
  checkCurrentTracking,
  readTracking,
  requireTracking,
  trackingConfig,
} from './funding-decision.ts';
import type { DecisionBasis, TrackingPorts, TrackingSummary } from './funding-decision.ts';

interface Actor {
  actor: 'human';
  humanSessionId: string;
  signal: AbortSignal;
  selectedAccountId?: string;
}
interface Bound {
  accountId: string;
  selectionRevision: number;
  allowedScopes: readonly string[];
}
interface Frozen {
  key: string;
  request: TrackingReviewRequest;
  fingerprint: string;
  expires: number;
}
const baseScopes = ['trade', 'broker', 'compute', 'portfolio'];
const noWrite = {
  orderSubmitted: false,
  moneyTransferred: false,
  tradingAuthority: false,
} as const;
/** Explicit user changes to the local tracking policy only. No broker write port. */
export class FundingTrackingService {
  private readonly ports: TrackingPorts;
  private readonly cards = new Map<string, Frozen>();
  constructor(ports: TrackingPorts) {
    this.ports = ports;
  }
  private actor(accountId: string, ctx: Actor): void {
    ctx.signal.throwIfAborted();
    requireTracking(
      ctx.actor === 'human' && ctx.humanSessionId && ctx.selectedAccountId === accountId,
      'TRACKING_SCOPE',
      403,
    );
  }
  private state(input: Bound, ctx: Actor): TrackingSummary {
    const { accountId, allowedScopes } = input;
    this.actor(accountId, ctx);
    requireTracking(
      baseScopes.every((s) => allowedScopes.includes(s)),
      'TRACKING_SCOPE',
      403,
    );
    const plan = this.ports.planFor(accountId);
    const history = this.ports.history(accountId);
    requireTracking(!plan || plan.accountId === accountId);
    requireTracking(
      history.every((r) => r.accountId === accountId && r.decision.planId === plan?.id),
      'TRACKING_RECORD',
    );
    const needed = [...(plan?.requiredScopes ?? []), ...history.flatMap((r) => r.requiredScopes)];
    requireTracking(
      needed.every((s) => allowedScopes.includes(s)),
      'TRACKING_SCOPE',
      403,
    );
    return { plan, history };
  }
  private present(input: Bound, state: TrackingSummary): TrackingStatus {
    const p = this.ports;
    const { plan, history } = state;
    const active = history[0];
    const { accountId, selectionRevision } = input;
    const issues: string[] = [];
    let observed: ReturnType<typeof readTracking> | null = null;
    if (plan) {
      if (!p.allowed(accountId) || !p.ready(plan)) issues.push('ACCESS');
      else {
        try {
          observed = readTracking(p, accountId, plan);
          issues.push(...observed.issues);
          const last = history.find((record) => record.decision.observation);
          if (
            last?.decision.observation &&
            observed.observation &&
            observed.evidence?.sourceKey === last.sourceKey &&
            Date.parse(observed.observation.receivedAt) <
              Date.parse(last.decision.observation.receivedAt)
          )
            issues.push('TRACKING_READ_CHANGED');
          if (!issues.length && plan.snapshot) checkCurrentTracking(plan, observed, p.now());
        } catch (error) {
          if (!(error instanceof Error && 'code' in error && typeof error.code === 'string'))
            throw error;
          if (
            error.code === 'BUDGET_PROTECTION_SOURCE' ||
            error.code === 'BUDGET_PROTECTION_RECORD'
          )
            issues.push('SOURCE');
          else if (error.code.startsWith('TRACKING_') || error.code.startsWith('ALLOCATION_'))
            issues.push(error.code);
          else throw error;
        }
      }
      if (plan.state !== 'ACTIVE') issues.push('PLAN_PAUSED');
      if (
        !plan.snapshot ||
        plan.snapshot.accountId !== accountId ||
        Date.parse(plan.snapshot.asOf) > p.now() ||
        Date.parse(plan.snapshot.asOf) + plan.maxSnapshotAgeSeconds * 1000 <= p.now()
      )
        issues.push('PLAN_STALE');
    }
    const match =
      plan &&
      active &&
      active.configurationHash === p.hash(trackingConfig(plan)) &&
      active.readRevision === observed?.evidence?.readRevision &&
      active.sourceKey === observed?.evidence?.sourceKey;
    const phase = !plan
      ? 'NO_PLAN'
      : !active
        ? 'NOT_TRACKED'
        : active.phase === 'PAUSED'
          ? 'PAUSED'
          : match && issues.length === 0
            ? 'ACTIVE'
            : 'REVIEW_REQUIRED';
    return TrackingStatusSchema.parse({
      accountId,
      selectionRevision,
      phase,
      issues,
      ...noWrite,
      plan: plan
        ? {
            id: plan.id,
            revision: plan.revision,
            name: plan.name,
            capitalMinor: plan.capitalMinor,
            state: plan.state,
            asOf: plan.snapshot?.asOf ?? null,
          }
        : null,
      trackingRevision: active?.revision ?? 0,
      observation: observed?.observation ?? null,
      lastDecision: active?.decision ?? null,
      history: history.map(({ revision, reviewedAt, decision: d }) => ({
        revision,
        reviewedAt,
        action: d.action,
        capitalMinor: d.capitalMinor,
        capitalChangeMinor: d.capitalChangeMinor,
        observation: d.observation,
        accountChanges: d.accountChanges,
      })),
      historyTruncated: (active?.revision ?? 0) > history.length,
    });
  }
  async status(raw: unknown, ctx: Actor): Promise<TrackingStatus> {
    const input = TrackingStatusRequestSchema.parse(raw);
    const p = this.ports;
    let expected: string | undefined;
    if (input.refresh) {
      const start = p.transaction(() => this.state(input, ctx));
      requireTracking(
        start.plan && p.allowed(input.accountId) && p.capture,
        'TRACKING_UNAVAILABLE',
        403,
      );
      const key = this.key(ctx, input.accountId);
      for (const [id, row] of this.cards) if (key === row.key) this.cards.delete(id);
      expected = await p.capture(input.accountId, ctx.signal);
      requireTracking(expected, 'TRACKING_READ');
      ctx.signal.throwIfAborted();
    }
    return p.transaction(() => {
      const result = this.present(input, this.state(input, ctx));
      if (expected) requireTracking(p.latest(input.accountId)?.snapshot.id === expected);
      return result;
    });
  }
  private key(ctx: Actor, accountId: string): string {
    return this.ports.hash([ctx.humanSessionId, accountId]);
  }
  review(raw: unknown, ctx: Actor): TrackingChallenge {
    const input = TrackingReviewRequestSchema.parse(raw);
    const p = this.ports;
    const basis = p.transaction(() => freezeTracking(p, input, this.state(input, ctx)));
    const key = this.key(ctx, input.accountId);
    for (const [id, row] of this.cards)
      if (row.expires <= p.now() || row.key === key) this.cards.delete(id);
    requireTracking(this.cards.size < 100, 'CHALLENGE_LIMIT', 429);
    const challengeId = p.secret();
    const card = TrackingChallengeSchema.parse({
      accountId: input.accountId,
      selectionRevision: input.selectionRevision,
      challengeId,
      expiresAt: new Date(basis.deadline).toISOString(),
      decision: basis.decision,
    });
    this.cards.set(challengeId, {
      key,
      request: input,
      fingerprint: basis.fingerprint,
      expires: basis.deadline,
    });
    return card;
  }
  private take(
    input: { accountId: string; selectionRevision: number; challengeId: string },
    ctx: Actor,
  ): Frozen {
    this.actor(input.accountId, ctx);
    const row = this.cards.get(input.challengeId);
    requireTracking(
      row && row.key === this.key(ctx, input.accountId),
      'TRACKING_CONFIRMATION',
      403,
    );
    this.cards.delete(input.challengeId);
    requireTracking(
      row.expires > this.ports.now() && row.request.selectionRevision === input.selectionRevision,
      'TRACKING_CONFIRMATION',
      403,
    );
    return row;
  }
  release(
    raw: unknown,
    ctx: Actor,
  ): { accountId: string; selectionRevision: number; released: true } {
    const input = TrackingReleaseSchema.parse(raw);
    this.take(input, ctx);
    return {
      accountId: input.accountId,
      selectionRevision: input.selectionRevision,
      released: true,
    };
  }
  private receipt(b: DecisionBasis, state: TrackingSummary): TrackingRecord {
    const { decision } = b;
    const old = state.history[0];
    const requiredScopes = [
      ...new Set([...(old?.requiredScopes ?? []), ...state.plan!.requiredScopes]),
    ];
    const body = {
      accountId: decision.accountId,
      revision: decision.trackingRevision + 1,
      phase: decision.action === 'PAUSE' ? 'PAUSED' : 'ACTIVE',
      reviewedAt: new Date(this.ports.now()).toISOString(),
      decision,
      requiredScopes,
      readRevision: b.readRevision,
      sourceKey: b.sourceKey,
      configurationHash: this.ports.hash(decision.configuration),
      previousHash: old?.hash ?? null,
    };
    return TrackingRecordSchema.parse({ ...body, hash: this.ports.hash(body) });
  }
  confirm(raw: unknown, ctx: Actor): TrackingStatus {
    const input = TrackingConfirmSchema.parse(raw);
    const card = this.take(input, ctx);
    const p = this.ports;
    requireTracking(
      p.hash([...input.allowedScopes].sort()) === p.hash([...card.request.allowedScopes].sort()),
      'TRACKING_SCOPE',
      403,
    );
    return p.transaction(() => {
      const current = this.state(input, ctx);
      const basis = freezeTracking(p, card.request, current);
      requireTracking(
        basis.fingerprint === card.fingerprint && current.plan && card.expires > p.now(),
      );
      const receipt = this.receipt(basis, current);
      ctx.signal.throwIfAborted();
      p.apply(receipt, current.plan);
      const result = this.present(input, this.state(input, ctx));
      requireTracking(result.trackingRevision === receipt.revision);
      ctx.signal.throwIfAborted();
      return result;
    });
  }
}
