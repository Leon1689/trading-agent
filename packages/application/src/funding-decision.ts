import type { FundingPorts } from './allocation-funding.ts';
import type { ProtectionPorts, ReviewedProtection } from './execution-protection.ts';
import { TrackingDecisionSchema } from '../../contracts/src/funding-tracking.ts';
import type {
  TrackingDecision,
  TrackingObservation,
  TrackingRecord,
  TrackingReviewRequest,
} from '../../contracts/src/funding-tracking.ts';
import { AllocationConfigurationSchema } from '../../contracts/src/strategy-allocation.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { calculateAllocation, type AllocationPlan } from '../../domain/src/strategy-allocation.ts';
import {
  trackingBalances,
  compareTrackedBalances,
  checkTrackingCoverage,
} from '../../domain/src/funding-tracking.ts';

export type TrackingEvidence = NonNullable<ReturnType<ProtectionPorts['latest']>> & {
  protection?: ReviewedProtection;
};
export interface TrackingPorts extends Pick<
  FundingPorts,
  'now' | 'transaction' | 'hash' | 'orders' | 'allowed' | 'ready'
> {
  planFor(accountId: string): AllocationPlan | null;
  latest(accountId: string, candidateId?: string, selectionKey?: string): TrackingEvidence | null;
  offer(accountId: string, selectionKey: string): TrackingEvidence | null;
  adopt(accountId: string, selectionKey: string, snapshotId: string): void;
  capture?(id: string, signal: AbortSignal, selectionKey: string): Promise<string>;
  secret(): string;
  history(accountId: string): TrackingRecord[];
  apply(record: TrackingRecord, plan: AllocationPlan): void;
}
export interface TrackingSummary {
  plan: AllocationPlan | null;
  history: TrackingRecord[];
}
export type DecisionBasis = {
  decision: TrackingDecision;
  fingerprint: string;
  readRevision: number;
  sourceKey: string;
  deadline: number;
};

export function requireTracking(
  value: unknown,
  code = 'TRACKING_CHANGED',
  status = 409,
): asserts value {
  if (!value) throw new TradingError(code, '请核对账户、跟踪资金及最新计划。', status);
}
export function trackingConfig(
  plan: AllocationPlan,
): ReturnType<typeof AllocationConfigurationSchema.parse> {
  return AllocationConfigurationSchema.parse(
    Object.fromEntries(
      Object.keys(AllocationConfigurationSchema.shape).map((key) => [key, Reflect.get(plan, key)]),
    ),
  );
}
export function readTracking(
  ports: TrackingPorts,
  accountId: string,
  plan: AllocationPlan,
  candidateId?: string,
  selectionKey?: string,
): {
  observation: TrackingObservation | null;
  issues: string[];
  evidence: ReturnType<TrackingPorts['latest']>;
  ordersKey: string | null;
} {
  const evidence = ports.latest(accountId, candidateId, selectionKey);
  if (!evidence) return { issues: ['NO_READ'], evidence, observation: null, ordersKey: null };
  const orders = ports.orders(accountId);
  const data = trackingBalances(evidence.snapshot, plan, orders, ports.now(), candidateId);
  if (data.observation && evidence.protection) {
    const expires = Math.min(
      Date.parse(evidence.protection.expiresAt),
      Date.parse(data.observation.expiresAt),
      plan.snapshot ? Date.parse(plan.snapshot.asOf) + plan.maxSnapshotAgeSeconds * 1000 : Infinity,
    );
    if (expires <= ports.now() || expires <= Date.parse(data.observation.receivedAt))
      return { issues: ['TIME'], evidence, observation: null, ordersKey: null };
    data.observation.expiresAt = new Date(expires).toISOString();
  }
  return {
    ...data,
    evidence,
    ordersKey: ports.hash(orders.map((o) => [o.id, o.revision, o.status])),
  };
}
export function checkCurrentTracking(
  plan: AllocationPlan,
  read: ReturnType<typeof readTracking>,
  now: number,
): void {
  const { observation, evidence, issues } = read;
  requireTracking(
    observation && evidence && !issues.length && observation.source === evidence.source,
    'TRACKING_COVERAGE',
  );
  const snapshot = plan.snapshot;
  requireTracking(
    snapshot &&
      Date.parse(snapshot.asOf) <= now &&
      Date.parse(snapshot.asOf) + plan.maxSnapshotAgeSeconds * 1000 > now,
    'TRACKING_PLAN_STALE',
  );
  checkTrackingCoverage(
    plan,
    snapshot,
    evidence.snapshot,
    observation,
    calculateAllocation(plan, snapshot, new Date(now).toISOString()),
  );
}
export function freezeTracking(
  ports: TrackingPorts,
  input: TrackingReviewRequest,
  state: TrackingSummary,
  selectionKey: string,
): DecisionBasis {
  const { plan, history } = state;
  const current = history[0];
  const { accountId, planRevision, planId, trackingRevision } = input;
  requireTracking(
    plan &&
      plan.accountId === accountId &&
      plan.id === planId &&
      plan.revision === planRevision &&
      trackingRevision === (current?.revision ?? 0),
  );
  const period = ports.now() + 120000;
  const prior = current?.decision;
  const beforeMinor = prior?.capitalMinor ?? '0';
  const common = {
    accountId,
    planId,
    planRevision,
    trackingRevision,
    planCapitalMinor: plan.capitalMinor,
    currency: 'USD',
    environment: 'PAPER',
    orderSubmitted: false,
    moneyTransferred: false,
    tradingAuthority: false,
    automaticOrders: false,
  };
  if (input.action === 'PAUSE') {
    requireTracking(current?.phase === 'ACTIVE' && prior, 'TRACKING_NOT_ACTIVE');
    const decision = TrackingDecisionSchema.parse({
      ...prior,
      ...common,
      action: 'PAUSE',
      planWillPause: false,
      observation: null,
      accountChanges: null,
      planAsOf: null,
      planNavMinor: null,
      requiredCashMinor: null,
      beforeMinor,
      capitalChangeMinor: '0',
    });
    return {
      decision,
      readRevision: current.readRevision,
      sourceKey: current.sourceKey,
      deadline: period,
      fingerprint: ports.hash([decision, current.hash, plan]),
    };
  }
  requireTracking(ports.allowed(accountId) && ports.ready(plan), 'TRACKING_UNAVAILABLE', 403);
  const snapshot = plan.snapshot;
  const now = ports.now();
  requireTracking(
    snapshot &&
      snapshot.accountId === accountId &&
      Date.parse(snapshot.asOf) <= now &&
      now < Date.parse(snapshot.asOf) + plan.maxSnapshotAgeSeconds * 1000,
    'TRACKING_PLAN_STALE',
  );
  const { capitalMinor } = input;
  const configuration = { ...trackingConfig(plan), capitalMinor };
  const { observation, issues, evidence, ordersKey } = readTracking(
    ports,
    accountId,
    plan,
    undefined,
    selectionKey,
  );
  requireTracking(
    observation &&
      evidence &&
      observation.snapshotId === input.snapshotId &&
      observation.source === evidence.source,
    'TRACKING_READ',
  );
  requireTracking(issues.length === 0, 'TRACKING_COVERAGE');
  const calculation = calculateAllocation(configuration, snapshot, new Date(now).toISOString());
  const requiredCashMinor = checkTrackingCoverage(
    configuration,
    snapshot,
    evidence.snapshot,
    observation,
    calculation,
  );
  const { sourceKey, readRevision } = evidence;
  const last = history.find((h) => h.decision.observation);
  const previous = last?.sourceKey === sourceKey ? last.decision.observation : null;
  if (previous)
    requireTracking(
      Date.parse(previous.receivedAt) <= Date.parse(observation.receivedAt),
      'TRACKING_READ',
    );
  const action = !current
    ? 'START'
    : current.phase === 'PAUSED'
      ? 'RESUME'
      : current.configurationHash !== ports.hash(configuration)
        ? 'ADJUST'
        : 'REVIEW';
  const decision = TrackingDecisionSchema.parse({
    ...common,
    action,
    beforeMinor,
    capitalMinor,
    capitalChangeMinor: String(BigInt(capitalMinor) - BigInt(beforeMinor)),
    configuration,
    planWillPause: capitalMinor !== plan.capitalMinor,
    planAsOf: snapshot.asOf,
    planNavMinor: calculation.navMinor,
    requiredCashMinor,
    observation,
    accountChanges: compareTrackedBalances(observation, previous),
    funds: calculation.funds,
    unallocatedMinor: calculation.unallocatedMinor,
  });
  const deadline = Math.min(
    period,
    Date.parse(observation.expiresAt),
    Date.parse(snapshot.asOf) + 1000 * plan.maxSnapshotAgeSeconds,
  );
  requireTracking(deadline > ports.now(), 'TRACKING_CHANGED');
  return {
    decision,
    readRevision,
    sourceKey,
    deadline,
    fingerprint: ports.hash([
      decision,
      current?.hash ?? null,
      plan,
      evidence,
      ordersKey,
      calculation,
    ]),
  };
}
/** Adds a restriction only for accounts enrolled in tracking. No authority flows from this record. */
export function trackingOrderVersion(
  ports: TrackingPorts,
  accountId: string,
  planId: string,
  fixture: boolean,
  candidateId: string,
): string | null {
  const stored = ports.history(accountId)[0];
  if (!stored) return null;
  const plan = ports.planFor(accountId);
  requireTracking(
    stored.phase === 'ACTIVE' &&
      plan &&
      plan.id === planId &&
      stored.decision.planId === plan.id &&
      plan.state === 'ACTIVE' &&
      stored.configurationHash === ports.hash(trackingConfig(plan)) &&
      ports.allowed(accountId) &&
      ports.ready(plan),
    'TRACKING_PAUSED',
  );
  const read = readTracking(ports, accountId, plan, candidateId);
  const latest = read.evidence;
  requireTracking(
    latest &&
      stored.readRevision === latest.readRevision &&
      stored.sourceKey === latest.sourceKey &&
      (latest.source !== 'SYNTHETIC_FIXTURE' || fixture) &&
      latest.source === stored.decision.observation?.source,
    'TRACKING_SOURCE_CHANGED',
  );
  requireTracking(
    read.observation &&
      Date.parse(read.observation.receivedAt) >= Date.parse(stored.decision.observation.receivedAt),
    'TRACKING_READ_CHANGED',
  );
  checkCurrentTracking(plan, read, ports.now());
  return stored.hash;
}
