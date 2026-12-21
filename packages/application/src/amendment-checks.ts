import {
  AmendmentFieldsSchema,
  AmendmentStatusSchema,
  AmendmentTermsSchema,
  AmendmentBasisSchema,
  AmendmentEstimateSchema,
  AmendmentSnapshotSchema,
} from '../../contracts/src/paper-amendment.ts';
import type {
  AmendmentJournal,
  AmendmentTerms,
  AmendmentRequest,
  AmendmentStatus,
  AmendmentReviewRequest,
  AmendmentBasis,
  AmendmentSnapshot,
} from '../../contracts/src/paper-amendment.ts';
import type { OrderRecord, OrderDependencies } from '../../domain/src/order-state.ts';
import { orderState } from '../../domain/src/order-state.ts';
import {
  checkAmendment as check,
  openAmendment,
  priceNotional,
} from '../../domain/src/paper-amendment.ts';
import type { BudgetAssessment } from '../../domain/src/execution-budget.ts';
import { commissionMinor } from './execution-protection.ts';

export interface AmendmentActor {
  actor: 'human';
  humanSessionId: string;
  selectedAccountId?: string;
  signal: AbortSignal;
}
export interface AmendmentPorts {
  orders: OrderDependencies;
  enabled(id: string): boolean;
  key(): string;
  linked(id: string): boolean;
  latest(row: OrderRecord): AmendmentJournal | null;
  save(record: AmendmentJournal): void;
  inspect(terms: AmendmentTerms, signal: AbortSignal): Promise<unknown>;
  estimate(terms: AmendmentTerms, previewId: string, signal: AbortSignal): Promise<unknown>;
  modify(terms: AmendmentTerms, signal: AbortSignal, guard: () => void): Promise<unknown>;
}
export type RequestKey = Pick<
  AmendmentRequest,
  'accountId' | 'orderId' | 'revision' | 'selectionRevision'
>;
export function scope(input: RequestKey, ctx: AmendmentActor): void {
  ctx.signal.throwIfAborted();
  check(
    ctx.actor === 'human' && ctx.humanSessionId && ctx.selectedAccountId === input.accountId,
    'AMENDMENT_SCOPE',
    403,
  );
}
function visibleOrder(row: OrderRecord): boolean {
  const o = row.receipt;
  return !!(
    o &&
    o.snapshot &&
    o.orderId &&
    String(o.orderId) === row.brokerOrderId &&
    ['Submitted', 'PreSubmitted'].includes(o.status ?? '') &&
    o.filledQuantity != null &&
    /^0(?:\.0+)?$/.test(String(o.filledQuantity)) &&
    o.remainingQuantity != null &&
    /^\d+(?:\.0+)?$/.test(String(o.remainingQuantity)) &&
    Number(o.remainingQuantity) === row.fields.quantity
  );
}
export interface CurrentAmendment {
  row: OrderRecord;
  prior: AmendmentJournal | null;
  status: AmendmentStatus;
}
export function currentAmendment(
  p: AmendmentPorts,
  input: RequestKey,
  ctx: AmendmentActor,
): CurrentAmendment {
  scope(input, ctx);
  const { orderId, accountId, selectionRevision, revision } = input;
  const { repository, now } = p.orders;
  const row = repository.require(orderId);
  check(row.id === orderId && row.fields.accountId === accountId, 'AMENDMENT_SCOPE', 403);
  check(row.revision === revision);
  const prior = p.latest(row);
  const previous = row.amendment;
  const warning = previous?.stage === 'AWAITING_REPLY';
  const busy = !!row.approval || repository.pendingExcept(row.id).length > 0 || !!row.pendingAction;
  const elapsed = previous ? now() - Date.parse(previous.updatedAt) : 0;
  const inFlight = previous?.stage === 'SUBMITTING' && elapsed < 60000;
  const access =
    p.enabled(accountId) && (!prior || !openAmendment(previous) || prior.gatewayKey === p.key());
  const linked = row.replacementOrigin || row.replacementPlan || p.linked(row.id) || row.wheel;
  const kind = orderState(row).kind;
  const terminal = ['FILLED', 'CANCELLED', 'EXPIRED', 'REJECTED'].includes(kind);
  const working = !row.lookupGap && kind === 'ACKNOWLEDGED' && visibleOrder(row);
  const canDecline = !!(access && warning && !busy && prior?.replyId);
  let issue: AmendmentStatus['issue'] = null;
  if (!access) issue = 'DISABLED';
  else if (inFlight || busy) issue = 'BUSY';
  else if (terminal) issue = 'CLOSED';
  else if (linked) issue = 'LINKED';
  else if (
    !AmendmentFieldsSchema.safeParse(row.fields).success ||
    !row.brokerOrderId ||
    !row.submissionStartedAt
  )
    issue = 'UNSUPPORTED';
  else if (warning && prior && now() >= Date.parse(prior.amendment.requestedAt) + 120000)
    issue = 'EXPIRED';
  else if (!working) issue = 'READ_REQUIRED';
  else if (!warning && openAmendment(previous)) issue = 'UNCERTAIN';
  const status = AmendmentStatusSchema.parse({
    orderId,
    accountId,
    selectionRevision,
    revision,
    environment: 'PAPER',
    issue,
    canAmend: !issue && !warning,
    canDecline,
    canReply: canDecline && !issue,
    canReconcile:
      access && !inFlight && !row.approval && openAmendment(previous) && (!warning || terminal),
    amendment: previous ?? null,
  });
  return { row, prior, status };
}

function economics(
  p: AmendmentPorts,
  row: OrderRecord,
  prior: AmendmentJournal | null,
): { guard: string; siblings: (string | number)[][]; budget: BudgetAssessment | null | undefined } {
  const { orders: d } = p;
  check(!d.allocationVersion?.(row) && !p.linked(row.id), 'AMENDMENT_LINKED');
  const budget = d.budget?.assess(row);
  check(!budget || budget.decision === 'ALLOW', 'AMENDMENT_BUDGET');
  const siblings = d.repository
    .accountOrders(row.fields.accountId!)
    .filter((o) => o.id !== row.id)
    .map((o) => [o.id, o.revision, o.status]);
  return {
    guard: d.hash([p.key(), prior?.hash ?? null, row, budget ?? null, siblings]),
    siblings,
    budget,
  };
}

export function verifyDispatch(
  p: AmendmentPorts,
  input: AmendmentReviewRequest,
  ctx: AmendmentActor,
  before: ReturnType<typeof preflight>,
  reserved: { row: OrderRecord; journal: AmendmentJournal },
  expires: number,
): void {
  const { orders: d } = p;
  scope(input, ctx);
  d.ensureEnabled();
  const row = d.repository.require(input.orderId);
  const at = d.now();
  check(
    at < expires &&
      at >= Date.parse(reserved.journal.amendment.updatedAt) &&
      p.enabled(input.accountId) &&
      reserved.journal.gatewayKey === p.key() &&
      d.hash(row) === d.hash(reserved.row) &&
      p.latest(row)?.hash === reserved.journal.hash &&
      !d.repository.pendingExcept(row.id).length,
    'AMENDMENT_CHANGED',
  );
  if (input.action === 'DECLINE') return;
  validateRead(reserved.journal.basis.observed, before.terms, at);
  check(
    economics(p, before.current.row, before.current.prior).guard === before.guard,
    'AMENDMENT_CHANGED',
  );
}

export function preflight(
  p: AmendmentPorts,
  input: AmendmentReviewRequest,
  ctx: AmendmentActor,
): {
  current: CurrentAmendment;
  terms: AmendmentTerms;
  guard: string;
  budgetRevision: number | null;
  feeCeilingMinor: string;
  otherOrders: number;
} {
  const current = currentAmendment(p, input, ctx);
  const { row, status, prior } = current;
  const { orders: d } = p;
  d.ensureEnabled();
  check(
    input.action === 'MODIFY'
      ? status.canAmend
      : input.action === 'ACCEPT'
        ? status.canReply
        : status.canDecline,
    status.issue === 'DISABLED' ? 'AMENDMENT_DISABLED' : 'AMENDMENT_PENDING',
  );
  const terms =
    input.action === 'MODIFY'
      ? AmendmentTermsSchema.safeParse({
          fields: row.fields,
          clientOrderId: row.clientOrderId,
          brokerOrderId: row.brokerOrderId,
          targetLimit: input.targetLimit,
        })
      : AmendmentTermsSchema.safeParse(prior?.basis.terms);
  check(terms.success, 'AMENDMENT_TERMS');
  const t = terms.data;
  check(
    t.brokerOrderId === row.brokerOrderId &&
      t.clientOrderId === row.clientOrderId &&
      d.hash(t.fields) === d.hash(AmendmentFieldsSchema.parse(row.fields)),
    'AMENDMENT_CHANGED',
  );
  if (input.action === 'DECLINE') {
    check(prior?.replyId);
    return {
      current,
      terms: t,
      guard: d.hash([p.key(), prior.hash, row]),
      budgetRevision: prior.basis.budgetRevision,
      feeCeilingMinor: prior.basis.feeCeilingMinor,
      otherOrders: prior.basis.otherOrders,
    };
  }
  const { guard, siblings, budget } = economics(p, row, prior);
  const fee = budget
    ? BigInt(budget.commitment.feeReserveMinor)
    : (commissionMinor(row) ?? (prior ? BigInt(prior.basis.estimate.feeMinor) : null));
  check(fee !== null, 'AMENDMENT_FEES');

  return {
    current,
    terms: t,
    guard,
    budgetRevision: budget?.policyRevision ?? null,
    feeCeilingMinor: String(fee),
    otherOrders: siblings.length,
  };
}
export function validateRead(value: unknown, t: AmendmentTerms, now: number): AmendmentSnapshot {
  const parsed = AmendmentSnapshotSchema.safeParse(value);
  check(parsed.success, 'AMENDMENT_OBSERVATION');
  const o = parsed.data;
  const elapsed = now - Date.parse(o.observedAt);
  check(
    o.brokerOrderId === t.brokerOrderId &&
      o.accountId === t.fields.accountId &&
      o.clientOrderId === t.clientOrderId &&
      elapsed >= 0 &&
      elapsed < 30000 &&
      o.filledQuantity <= t.fields.quantity &&
      o.remainingQuantity <= t.fields.quantity,
    'AMENDMENT_OBSERVATION',
  );
  return o;
}
export async function checkAtGateway(
  p: AmendmentPorts,
  input: AmendmentReviewRequest,
  before: ReturnType<typeof preflight>,
  ctx: AmendmentActor,
  frozen?: AmendmentBasis,
): Promise<AmendmentBasis> {
  const { terms, feeCeilingMinor, budgetRevision, otherOrders, current } = before;
  const { fields: f } = terms;
  const { orders: d } = p;
  const signal = ctx.signal;
  if (input.action === 'DECLINE') {
    await d.gateway.session(input.accountId, signal);
    scope(input, ctx);
    check(current.prior?.replyId);
    return current.prior.basis;
  }
  const estimate = AmendmentEstimateSchema.safeParse(
    input.action === 'MODIFY'
      ? await p.estimate(terms, d.createClientId(), signal)
      : current.prior?.basis.estimate,
  );
  scope(input, ctx);
  check(
    estimate.success && BigInt(estimate.data.feeMinor) <= BigInt(feeCeilingMinor),
    'AMENDMENT_FEES',
  );
  const q = estimate.data;
  check(f.side !== 'SELL' || q.position >= f.quantity, 'AMENDMENT_POSITION');
  const observed = validateRead(await p.inspect(terms, signal), terms, d.now());
  scope(input, ctx);
  const age = d.now() - Date.parse(q.observedAt);
  check(age >= 0 && age < 120000, 'AMENDMENT_EXPIRED');
  const parsed = AmendmentBasisSchema.safeParse({
    terms,
    estimate: q,
    observed,
    budgetRevision,
    feeCeilingMinor,
    otherOrders,
    approvedLimitMinor: priceNotional(f.limitPrice, f.quantity),
    proposedLimitMinor: priceNotional(terms.targetLimit, f.quantity),
  });
  check(parsed.success, 'AMENDMENT_OBSERVATION');
  if (frozen) {
    const current = {
      ...parsed.data,
      estimate: { ...q, observedAt: frozen.estimate.observedAt },
      observed: { ...observed, observedAt: frozen.observed.observedAt },
    };
    check(d.hash(frozen) === d.hash(current), 'AMENDMENT_CHANGED');
  }
  return parsed.data;
}
