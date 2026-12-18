import { fields } from '../../domain/src/execution-valuation.ts';
import { PreviewFeeSchema } from '../../contracts/src/order-resources.ts';
import {
  AllocationFundingInputSchema,
  AllocationFundingReviewSchema,
  type AllocationFundingReview,
  type AllocationFundingInput,
  type AllocationOrigin,
  type FundingReceipt,
} from '../../contracts/src/allocation-funding.ts';
import { AllocationAdjustmentSchema } from '../../contracts/src/strategy-allocation.ts';
import type { AccountSnapshot, AccountDocument } from '../../domain/src/accounts.ts';
import { compareAllocationFunds, type FundingIssue } from '../../domain/src/allocation-funding.ts';
import type { OrderRecord } from '../../domain/src/order-state.ts';
import { orderResourceState } from '../../domain/src/order-resources.ts';
import {
  calculateAllocation,
  type AllocationPlan,
  type AllocationReport,
} from '../../domain/src/strategy-allocation.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { inconsistentRowTime, sourceTime } from '../../domain/src/value-account.ts';
import { accountActivity } from './account-activity.ts';

export interface FundingPorts {
  transaction<T>(work: () => T): T;
  now(): number;
  hash(value: unknown): string;
  plan(id: string): AllocationPlan;
  report(id: string): AllocationReport;
  ready(plan: AllocationPlan): boolean;
  draft(snapshotKey: string, symbol: string): OrderRecord | null;
  origin(draftId: string): AllocationOrigin | null;
  orders(accountId: string): OrderRecord[];
  source(accountId: string): { snapshot: AccountSnapshot; policyRevision: number };
  receipt(id: string): FundingReceipt | null;
  save(receipt: FundingReceipt): void;
  allowed(accountId: string): boolean;
  fixture: boolean;
}
function requireValue(value: unknown, code: string, reason: string, status = 409): asserts value {
  if (!value) throw new TradingError(code, reason, status);
}
function current(value: unknown): asserts value {
  requireValue(value, 'ALLOCATION_SOURCE_CHANGED', '资金计划、账户或草稿来源已变化，请重新核对。');
}
function noGrant(): never {
  throw new TradingError(
    'ALLOCATION_REVIEW_REQUIRED',
    '请先在持仓简报核对最新资金、持仓、挂单与本条订单预览。',
    409,
  );
}
function inspectFunding(
  ports: FundingPorts,
  input: AllocationFundingInput,
  plan: AllocationPlan,
): AllocationFundingReview {
  const { accountId, reportId, selectionRevision, symbol } = input;
  const now = ports.now();
  current(
    ports.allowed(accountId) &&
      plan.accountId === accountId &&
      plan.id === input.id &&
      plan.lastReportId === reportId &&
      plan.state === 'ACTIVE' &&
      plan.revision === input.expectedRevision &&
      plan.snapshot?.accountId === accountId &&
      ports.ready(plan),
  );
  const report = ports.report(reportId);
  current(
    report.id === reportId &&
      report.planId === plan.id &&
      report.accountId === accountId &&
      report.planRevision + 1 === plan.revision &&
      report.status === 'REVIEW_REQUIRED' &&
      report.calculation &&
      ports.hash(report.snapshot) === ports.hash(plan.snapshot),
  );
  const computed = calculateAllocation(plan, plan.snapshot, new Date(now).toISOString());
  const line = computed.adjustments.find((row) => row.symbol === symbol);
  current(
    line &&
      ports.hash(AllocationAdjustmentSchema.parse(line)) ===
        ports.hash(report.calculation.adjustments.find((row) => row.symbol === symbol) ?? null),
  );
  const key = JSON.stringify([accountId, new Date(plan.snapshot.asOf).toISOString()]);
  const draft = ports.draft(key, symbol);
  if (draft) {
    const link = ports.origin(draft.id);
    current(
      draft.fields.accountId === accountId &&
        link?.accountId === accountId &&
        link.symbol === symbol &&
        link.planId === plan.id &&
        link.snapshotKey === key &&
        link.terms === ports.hash(line),
    );
  }
  const { snapshot, policyRevision } = ports.source(accountId);
  current(
    snapshot.accountId === accountId && (!input.snapshotId || input.snapshotId === snapshot.id),
  );
  const activity = accountActivity(
    snapshot,
    {
      accountId,
      selectionRevision,
      snapshotId: snapshot.id,
      allowedScopes: ['broker', 'portfolio'],
    },
    {
      configuredIBKR: snapshot.source === 'ibkr' && snapshot.mode === 'live',
      executionPolicy: 'READ_ONLY',
    },
    now,
  );
  const issues = new Set<FundingIssue>();
  const evidence =
    snapshot.mode === 'synthetic'
      ? 'SYNTHETIC_FIXTURE'
      : snapshot.mode === 'live' && snapshot.source === 'ibkr'
        ? 'IBKR_READ_ONLY'
        : 'UNKNOWN';
  const synthetic = evidence === 'SYNTHETIC_FIXTURE';
  if (
    evidence === 'UNKNOWN' ||
    (!synthetic && (activity.session?.selected !== true || activity.environment !== 'PAPER')) ||
    snapshot.environment === 'LIVE' ||
    activity.explicitLocalSimulation
  )
    issues.add('SOURCE');
  const fresh = (time: number | null): time is number =>
    time !== null && time <= now && now - time < 1000 * plan.maxSnapshotAgeSeconds;
  if (!fresh(sourceTime(plan.snapshot.asOf))) issues.add('PLAN_STALE');
  // A new account read does not establish when each holding was valued. Only an
  // explicitly atomic synthetic snapshot can supply a missing row timestamp.
  const received = sourceTime(activity.receivedAt);
  let oldest = received;
  if (!fresh(received)) issues.add('TIME');
  const observe = (time: number | null): void => {
    if (!fresh(time) || received === null || time > received) issues.add('TIME');
    else if (oldest !== null) oldest = Math.min(oldest, time);
  };
  observe(sourceTime(synthetic ? activity.asOf : activity.session?.observedAt));
  for (const position of snapshot.data.positions) {
    const fallback = synthetic && activity.coverage.atomic && position.asOf === undefined;
    const at = sourceTime(fallback ? activity.asOf : position.asOf);
    observe(at);
    if (inconsistentRowTime(position, at)) issues.add('TIME');
  }
  // Observe every balance before evaluating whether later cash, funds and
  // positions can already include a local execution.
  for (const row of snapshot.data.cash ?? []) {
    const at = sourceTime(row.asOf);
    observe(at);
    if (inconsistentRowTime(row, at)) issues.add('TIME');
  }
  const summary = fields(snapshot.data.summary);
  const metric = fields(summary.availablefunds);
  const stamp = fields(snapshot.data.fundTimes).availablefunds;
  const availableAt = sourceTime(stamp === undefined ? metric.asOf : stamp);
  observe(availableAt);
  if (inconsistentRowTime(metric, availableAt)) issues.add('TIME');
  const local = ports.orders(accountId);
  const diff = compareAllocationFunds(
    {
      snapshot: plan.snapshot,
      calculation: computed,
      line,
      reserve: plan.cashReserveMinor,
      pauseBelow: plan.pauseBelowNavMinor,
      cash: activity.cash,
      funds: activity.funds,
      positions: snapshot.data.positions,
      executions: Array.isArray(snapshot.data.executions) ? snapshot.data.executions : [],
      orders: Array.isArray(snapshot.data.orders)
        ? snapshot.data.orders.filter(
            (v): v is AccountDocument => !!v && typeof v === 'object' && !Array.isArray(v),
          )
        : [],
      completePositions: activity.coverage.positions === 'REPORTED_COMPLETE',
      readTime: oldest === null ? null : new Date(oldest).toISOString(),
      draft,
      local,
    },
    issues,
  );
  const quote = PreviewFeeSchema.safeParse(draft?.preview);
  let previewFeeMinor: string | null = null;
  if (quote.success) {
    const [integer = '', fraction = ''] = quote.data.whatIf.amount.commission.split('.');
    const millionths = BigInt(integer) * 1000000n + BigInt(fraction.padEnd(6, '0'));
    previewFeeMinor = String((millionths + 9999n) / 10000n);
  }
  if (
    draft?.preview &&
    (previewFeeMinor === null || BigInt(previewFeeMinor) > BigInt(line.feeMinor))
  )
    issues.add('PREVIEW_FEES');
  observe(sourceTime(diff.cashAsOf));
  observe(sourceTime(diff.fundsAsOf));
  if (
    !Array.isArray(snapshot.data.orders) ||
    activity.orders.length !== snapshot.data.orders.length ||
    activity.coverage.orders === 'UNAVAILABLE' ||
    (synthetic && activity.coverage.orders !== 'REPORTED_COMPLETE') ||
    snapshot.missing.some(
      (v) => /order/i.test(v) && v !== 'order_visibility_limited_to_current_brokerage_session',
    )
  )
    issues.add('OPEN_ORDERS');
  if (
    snapshot.missing.some((v) => /(cash|funds).*(unavailable|missing|truncat|incomplete)/i.test(v))
  )
    issues.add('CASH');
  if (
    draft?.expiresAt &&
    (!Number.isFinite(Date.parse(draft.expiresAt)) || Date.parse(draft.expiresAt) <= now)
  )
    issues.add('PREVIEW_EXPIRED');
  // Bind the actual current preview, immutable report, source and competing order facts. The
  // human review and submission transition itself changes the draft revision, not these terms.
  const digest = ports.hash({
    plan,
    reportId,
    computed,
    policyRevision,
    snapshot,
    fields: draft?.fields ?? null,
    id: draft?.id ?? null,
    previewHash: draft?.previewHash ?? null,
    expiresAt: draft?.expiresAt ?? null,
    state: orderResourceState(accountId, draft?.id ?? '', local),
  });
  const receipt = draft && ports.receipt(draft.id);
  const recorded =
    receipt?.digest === digest &&
    receipt.planId === plan.id &&
    receipt.accountId === accountId &&
    receipt.reportId === reportId &&
    receipt.snapshotId === snapshot.id;
  return AllocationFundingReviewSchema.parse({
    planId: plan.id,
    planRevision: plan.revision,
    accountId,
    selectionRevision,
    reportId,
    symbol,
    snapshotId: snapshot.id,
    snapshotRevision: snapshot.revision,
    draftId: draft?.id ?? null,
    draftStatus: draft?.status ?? null,
    status: issues.size ? 'BLOCKED' : recorded ? 'RECORDED' : 'REVIEW_REQUIRED',
    digest,
    issues: [...issues],
    evidence,
    environment: activity.environment,
    receivedAt: activity.receivedAt,
    asOf: activity.asOf,
    planAsOf: plan.snapshot.asOf,
    orderCoverage: activity.coverage.orders,
    atomic: activity.coverage.atomic,
    planCashMinor: plan.snapshot.cashMinor,
    planNavMinor: computed.navMinor,
    pauseBelowNavMinor: plan.pauseBelowNavMinor,
    ...diff,
    linePrincipalMinor: line.notionalMinor,
    lineFeeMinor: line.feeMinor,
    previewFeeMinor,
    previewExpiresAt: draft?.expiresAt ?? null,
    tradingAuthority: false,
    orderSubmitted: false,
    liveWritesAllowed: false,
  });
}

export function reviewAllocationFunds(
  ports: FundingPorts,
  raw: unknown,
  context: { actor: string; signal?: AbortSignal },
): AllocationFundingReview {
  const input = AllocationFundingInputSchema.parse(raw);
  context.signal?.throwIfAborted();
  const access = (scopes: string[]): void => {
    requireValue(
      context.actor === 'human' &&
        scopes.every((s) =>
          input.allowedScopes.includes(s as (typeof input.allowedScopes)[number]),
        ),
      'SCOPE_DENIED',
      '需要本人允许读取账户、持仓、计划计算及交易草稿。',
      403,
    );
  };
  access(['broker', 'portfolio', 'compute', 'trade']);
  return ports.transaction(() => {
    const plan = ports.plan(input.id);
    access(plan.requiredScopes);
    const result = inspectFunding(ports, input, plan);
    context.signal?.throwIfAborted();
    if (!input.record) return result;
    current(
      input.snapshotId === result.snapshotId &&
        input.record.digest === result.digest &&
        input.record.draftId === result.draftId,
    );
    if (result.status === 'BLOCKED') noGrant();
    if (result.status === 'REVIEW_REQUIRED')
      ports.save({
        draftId: input.record.draftId,
        planId: plan.id,
        reportId: input.reportId,
        snapshotId: result.snapshotId,
        accountId: plan.accountId,
        digest: result.digest,
        recordedAt: new Date(ports.now()).toISOString(),
        authority: 'REVIEW_ONLY',
      });
    return AllocationFundingReviewSchema.parse({ ...result, status: 'RECORDED' });
  });
}

/** Called again inside the SUBMIT / REPLY transaction. This cannot approve or submit. */
export function requireAllocationFunds(ports: FundingPorts, order: OrderRecord): string | null {
  const source = ports.origin(order.id);
  if (!source) return null;
  const receipt = ports.receipt(order.id);
  if (!receipt || receipt.draftId !== order.id) noGrant();
  const plan = ports.plan(source.planId);
  current(
    order.fields.accountId === source.accountId &&
      receipt.planId === source.planId &&
      receipt.accountId === source.accountId,
  );
  const result = inspectFunding(
    ports,
    {
      id: plan.id,
      expectedRevision: plan.revision,
      accountId: source.accountId,
      selectionRevision: 1,
      reportId: receipt.reportId,
      symbol: source.symbol,
      snapshotId: receipt.snapshotId,
      allowedScopes: [],
    },
    plan,
  );
  if (
    result.status !== 'RECORDED' ||
    result.draftId !== order.id ||
    (result.evidence === 'SYNTHETIC_FIXTURE' && !ports.fixture)
  )
    noGrant();
  return result.digest;
}
