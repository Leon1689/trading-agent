import type { AmendmentState } from './paper-amendment.ts';
import { orderReceiptQuantities, receiptEvidenceMatches } from './order-receipt-quantities.ts';
import type { RequestCorrelation } from './run-diagnostics.ts';
import type { BudgetAssessment, BudgetCommitment, BudgetOrder } from './execution-budget.ts';
import { terminalReceipt } from './order-monitor.ts';
import type { OrderReceipt } from './order-monitor.ts';

export interface OrderFields {
  accountId?: string;
  symbol?: string;
  assetClass?: 'STOCK' | 'OPTION';
  side?: 'BUY' | 'SELL';
  positionEffect?: 'OPEN' | 'CLOSE';
  quantity?: number;
  type?: 'LIMIT';
  limitPrice?: string;
  currency?: 'USD';
  timeInForce?: 'DAY' | 'GTC';
  session?: 'REGULAR';
  conid?: number;
  expiration?: string;
  right?: 'CALL' | 'PUT';
  strike?: string;
  multiplier?: number;
}
export type OrderFieldName = keyof OrderFields;
export type HumanOrderAction = 'SUBMIT' | 'REPLY' | 'DECLINE' | 'CANCEL';
export type LegacyOrderStatus =
  | 'NEEDS_INPUT'
  | 'READY'
  | 'PREVIEWED'
  | 'SUBMITTING'
  | 'UNKNOWN'
  | 'AWAITING_BROKER_REPLY'
  | 'ACKNOWLEDGED'
  | 'CANCEL_PENDING'
  | 'REJECTED'
  | 'DECLINED'
  | 'DISCARDED';

export type ReviewableOrderState =
  | { kind: 'PREVIEWED' }
  | { kind: 'AWAITING_BROKER_REPLY' }
  | { kind: 'ACKNOWLEDGED' }
  | { kind: 'PARTIALLY_FILLED'; filledQuantity: number; remainingQuantity: number };

/** A receipt acknowledgement and a verified fill are distinct states. */
export type OrderState =
  | { kind: 'NEEDS_INPUT' }
  | { kind: 'READY' }
  | ReviewableOrderState
  | { kind: 'INACTIVE' }
  | { kind: 'UNMATCHED' }
  | { kind: 'AWAITING_HUMAN'; action: HumanOrderAction; previous: ReviewableOrderState }
  | { kind: 'SUBMITTING'; action: HumanOrderAction | null }
  | { kind: 'UNKNOWN'; action: HumanOrderAction | null }
  | { kind: 'FILLED'; filledQuantity: number; remainingQuantity: 0 }
  | { kind: 'CANCEL_PENDING' }
  | { kind: 'CANCELLED' }
  | { kind: 'EXPIRED'; reason: 'BROKER_REPORTED' }
  | { kind: 'REJECTED' }
  | { kind: 'DECLINED' }
  | { kind: 'DISCARDED' };

export interface TradingOrderReceipt extends OrderReceipt {
  [key: string]: unknown;
}
export interface OrderApproval {
  accountResourceVersion?: string;
  budgetPolicyRevision?: number | null;
  protectionVersion?: string;
  tokenHash: string;
  /** Missing on older records, which can still be released or reviewed again. */
  termsHash?: string;
  action: HumanOrderAction;
  expiresAt: number;
  previewHash?: string;
  wheel: Record<string, unknown> | null;
}
/** Local observations, not a broker balance or a declaration that a position is free. */
export interface OrderResourceReview {
  snapshot?: {
    id: string;
    revision: number;
    digest: string;
    asOf: string;
    mode: 'live' | 'synthetic';
  };
  accountId: string;
  checkedAt: string;
  otherSubmittedOrders: number;
  version: string;
  scope: 'LOCAL_ORDER_RECORDS';
}
/** A single-order status can help diagnosis, but never supersedes a missing list match. */
export type LookupDetail =
  | { kind: 'UNAVAILABLE' | 'UNVERIFIED' | 'NOT_REQUESTED' }
  | { kind: 'DETAIL_ONLY'; status: string };
export type MissingOrderObservation = { lookupMiss: LookupDetail };
export interface OrderRecord {
  lookupGap?: { since: string; detail: LookupDetail };
  amendment?: AmendmentState;
  replacementPlan?: {
    id: string;
    sourceFieldsHash: string;
    targetTotalQuantity: number;
    limitPrice: string;
    createdAt: string;
    replacementOrderId: string | null;
  };
  replacementOrigin?: {
    sourceOrderId: string;
    sourceRevision: number;
    sourceFieldsHash: string;
    sourceReceiptHash: string;
    sourceClientOrderId: string;
    sourceBrokerOrderId: string;
    planId: string;
    targetTotalQuantity: number;
    filledQuantity: number;
  };
  accountResourceReview?: OrderResourceReview | null;
  budgetCommitment?: BudgetCommitment;
  budgetSubmittedAt?: string;
  budgetAssessment?: BudgetAssessment | null;
  [key: string]: unknown;
  id: string;
  revision: number;
  fields: OrderFields;
  lastEdit?: { fromRevision: number; at: string; before: OrderFields; after: OrderFields };
  status: LegacyOrderStatus;
  clientOrderId: string;
  chatId?: string | null;
  sources?: { actor: string; message: string | null; at: string }[];
  missing?: { field: OrderFieldName; question: string }[];
  approval?: OrderApproval | null;
  preview?: Record<string, unknown> | null;
  previewHash?: string;
  expiresAt?: string;
  brokerOrderId?: string;
  replyId?: string | null;
  warnings?: string[];
  pendingAction?: HumanOrderAction | null;
  submissionStartedAt?: string;
  receipt?: TradingOrderReceipt | null;
  wheel?: Record<string, unknown> | null;
}
export type OrderBody = Omit<OrderRecord, 'id' | 'revision'>;
export type PublicOrder = Omit<OrderRecord, 'approval'> & {
  state: OrderState;
  requiresHumanConfirmation: true;
  mode: 'IBKR_PAPER';
  synthetic: boolean;
  executionResultIsFill: boolean;
  replacementDraftQuantity?: number | null;
};

export function observedOrderState(
  receipt: TradingOrderReceipt | null | undefined,
  quantity: number | undefined,
  assetClass?: 'STOCK' | 'OPTION',
): OrderState {
  const quantities = orderReceiptQuantities({ fields: { quantity, assetClass }, receipt });
  if (!quantities.consistent) return { kind: 'UNKNOWN', action: null };
  // Inactive may still change. A broker id alone is insufficient for review.
  if (receipt?.status === 'Inactive') return { kind: 'INACTIVE' };
  if (quantities.terminal && receipt?.status === 'Expired')
    return { kind: 'EXPIRED', reason: 'BROKER_REPORTED' };
  if (quantities.terminal && receipt?.status === 'Rejected') return { kind: 'REJECTED' };
  if (terminalReceipt(receipt, quantity, assetClass)) {
    return receipt?.status === 'Filled'
      ? { kind: 'FILLED', filledQuantity: Number(receipt.filledQuantity), remainingQuantity: 0 }
      : { kind: 'CANCELLED' };
  }
  const filled = Number(receipt?.filledQuantity);
  const remaining = Number(receipt?.remainingQuantity);
  if (
    receipt?.snapshot === true &&
    quantity !== undefined &&
    Number.isFinite(filled) &&
    Number.isFinite(remaining) &&
    filled > 0 &&
    filled < quantity &&
    remaining > 0 &&
    quantities.consistent
  ) {
    return { kind: 'PARTIALLY_FILLED', filledQuantity: filled, remainingQuantity: remaining };
  }
  return { kind: 'ACKNOWLEDGED' };
}

/** Old records are interpreted losslessly; new transitions keep the legacy status projection. */
export function orderState(record: OrderRecord): OrderState {
  let state: OrderState;
  switch (record.status) {
    case 'ACKNOWLEDGED':
      state = receiptEvidenceMatches(record)
        ? observedOrderState(record.receipt, record.fields.quantity, record.fields.assetClass)
        : { kind: 'UNKNOWN', action: null };
      break;
    case 'SUBMITTING':
      state = { kind: 'SUBMITTING', action: record.pendingAction ?? null };
      break;
    case 'UNKNOWN':
      state = { kind: 'UNKNOWN', action: record.pendingAction ?? null };
      break;
    default:
      state = { kind: record.status };
  }
  if (
    record.lookupGap &&
    (state.kind === 'INACTIVE' ||
      state.kind === 'ACKNOWLEDGED' ||
      state.kind === 'PARTIALLY_FILLED')
  ) {
    return { kind: 'UNMATCHED' };
  }
  if (record.approval && isReviewable(state)) {
    return { kind: 'AWAITING_HUMAN', action: record.approval.action, previous: state };
  }
  return state;
}

function isReviewable(state: OrderState): state is ReviewableOrderState {
  return (
    state.kind === 'PREVIEWED' ||
    state.kind === 'AWAITING_BROKER_REPLY' ||
    state.kind === 'ACKNOWLEDGED' ||
    state.kind === 'PARTIALLY_FILLED'
  );
}
export function isEditable(state: OrderState): boolean {
  return (
    state.kind === 'NEEDS_INPUT' ||
    state.kind === 'READY' ||
    state.kind === 'PREVIEWED' ||
    (state.kind === 'AWAITING_HUMAN' && state.previous.kind === 'PREVIEWED')
  );
}
export function canReview(state: OrderState, action: HumanOrderAction): boolean {
  const effective = state.kind === 'AWAITING_HUMAN' ? state.previous : state;
  switch (action) {
    case 'SUBMIT':
      return effective.kind === 'PREVIEWED';
    case 'REPLY':
    case 'DECLINE':
      return effective.kind === 'AWAITING_BROKER_REPLY';
    case 'CANCEL':
      return effective.kind === 'ACKNOWLEDGED' || effective.kind === 'PARTIALLY_FILLED';
  }
}
export function canRefresh(state: OrderState): boolean {
  const effective = state.kind === 'AWAITING_HUMAN' ? state.previous : state;
  return [
    'SUBMITTING',
    'UNKNOWN',
    'INACTIVE',
    'UNMATCHED',
    'ACKNOWLEDGED',
    'PARTIALLY_FILLED',
    'FILLED',
    'CANCELLED',
    'EXPIRED',
    'CANCEL_PENDING',
  ].includes(effective.kind);
}
export type BrokerOutcomeState = Extract<
  OrderState,
  { kind: 'ACKNOWLEDGED' | 'AWAITING_BROKER_REPLY' | 'REJECTED' | 'CANCEL_PENDING' | 'DECLINED' }
>;
export type OrderEvent =
  | { type: 'EDIT'; complete: boolean }
  | { type: 'PREVIEW' }
  | { type: 'REVIEW'; action: HumanOrderAction }
  | { type: 'RELEASE_REVIEW' }
  | { type: 'RESERVE' }
  | { type: 'BROKER_RESPONSE'; state: BrokerOutcomeState }
  | { type: 'SUBMISSION_UNCERTAIN' }
  | {
      type: 'OBSERVE';
      receipt: TradingOrderReceipt;
      quantity: number | undefined;
      assetClass?: 'STOCK' | 'OPTION';
    }
  | { type: 'DISCARD' };

/** Invalid transitions return null; callers cannot skip approval by setting a target status. */
export function transitionOrder(current: OrderState, event: OrderEvent): OrderState | null {
  switch (event.type) {
    case 'EDIT':
      return isEditable(current) ? { kind: event.complete ? 'READY' : 'NEEDS_INPUT' } : null;
    case 'PREVIEW':
      return isEditable(current) ? { kind: 'PREVIEWED' } : null;
    case 'REVIEW': {
      const effective = current.kind === 'AWAITING_HUMAN' ? current.previous : current;
      return isReviewable(effective) && canReview(effective, event.action)
        ? { kind: 'AWAITING_HUMAN', previous: effective, action: event.action }
        : null;
    }
    case 'RELEASE_REVIEW':
      return current.kind === 'AWAITING_HUMAN' ? current.previous : null;
    case 'RESERVE':
      return current.kind === 'AWAITING_HUMAN' && canReview(current.previous, current.action)
        ? { kind: 'SUBMITTING', action: current.action }
        : null;
    case 'BROKER_RESPONSE': {
      if (current.kind !== 'SUBMITTING' || current.action === null) return null;
      const accepted =
        current.action === 'CANCEL'
          ? ['CANCEL_PENDING']
          : current.action === 'DECLINE'
            ? ['DECLINED', 'REJECTED']
            : ['ACKNOWLEDGED', 'AWAITING_BROKER_REPLY', 'REJECTED'];
      return accepted.includes(event.state.kind) ? event.state : null;
    }
    case 'SUBMISSION_UNCERTAIN':
      return current.kind === 'SUBMITTING' ? { kind: 'UNKNOWN', action: current.action } : null;
    case 'OBSERVE': {
      if (!canRefresh(current)) return null;
      const next = observedOrderState(event.receipt, event.quantity, event.assetClass);
      if (next.kind === 'UNKNOWN') return null;
      const effective = current.kind === 'AWAITING_HUMAN' ? current.previous : current;
      if (
        (effective.kind === 'INACTIVE' || effective.kind === 'UNMATCHED') &&
        (next.kind === 'ACKNOWLEDGED' || next.kind === 'PARTIALLY_FILLED') &&
        (event.receipt.snapshot !== true ||
          !['PreSubmitted', 'Submitted', 'PartiallyFilled', 'Partially Filled'].includes(
            event.receipt.status ?? '',
          ) ||
          event.receipt.filledQuantity == null ||
          event.receipt.remainingQuantity == null ||
          Number(event.receipt.remainingQuantity) <= 0)
      )
        return null;
      if (
        effective.kind === 'UNMATCHED' &&
        (event.receipt.snapshot !== true ||
          event.receipt.filledQuantity == null ||
          event.receipt.remainingQuantity == null)
      )
        return null;
      // Late/contradictory observations cannot reopen completed orders or erase known fills.
      if (effective.kind === 'FILLED' && next.kind !== 'FILLED') return null;
      if (
        (effective.kind === 'CANCELLED' || effective.kind === 'EXPIRED') &&
        next.kind !== effective.kind &&
        next.kind !== 'FILLED'
      )
        return null;
      if (
        effective.kind === 'PARTIALLY_FILLED' &&
        (Number(event.receipt.filledQuantity) < effective.filledQuantity ||
          next.kind === 'ACKNOWLEDGED' ||
          (next.kind === 'PARTIALLY_FILLED' && next.filledQuantity < effective.filledQuantity))
      )
        return null;

      return current.kind === 'CANCEL_PENDING' &&
        next.kind !== 'FILLED' &&
        next.kind !== 'CANCELLED' &&
        next.kind !== 'EXPIRED' &&
        next.kind !== 'REJECTED'
        ? current
        : next;
    }
    case 'DISCARD':
      return isEditable(current) ? { kind: 'DISCARDED' } : null;
  }
}

export function legacyOrderStatus(state: OrderState): LegacyOrderStatus {
  switch (state.kind) {
    case 'AWAITING_HUMAN':
      return legacyOrderStatus(state.previous);
    case 'UNMATCHED':
    case 'INACTIVE':
    case 'PARTIALLY_FILLED':
    case 'FILLED':
    case 'CANCELLED':
    case 'EXPIRED':
      return 'ACKNOWLEDGED';
    default:
      return state.kind;
  }
}

export interface OrderRepository {
  require(id: string): OrderRecord;
  accountOrders(accountId: string): OrderRecord[];
  listIds(chatId?: string): string[];
  save(
    id: string,
    body: OrderBody,
    revision: number,
    correlation?: RequestCorrelation,
    reason?: 'RELEASE_REVIEW',
  ): OrderRecord;
  pendingExcept(id: string): string[];
  transaction<T>(work: () => T): T;
}
export interface OrderGateway {
  preview(
    fields: OrderFields,
    clientOrderId: string,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>>;
  session(accountId: string, signal?: AbortSignal): Promise<unknown>;
  positionEffect(fields: OrderFields, signal?: AbortSignal): Promise<unknown>;
  submit(fields: OrderFields, clientOrderId: string, signal?: AbortSignal): Promise<unknown>;
  cancel(accountId: string, brokerOrderId: string, signal?: AbortSignal): Promise<unknown>;
  reply(
    replyId: string,
    accept: boolean,
    signal?: AbortSignal,
    guard?: () => void,
  ): Promise<unknown>;
  find(
    fields: OrderFields,
    clientOrderId: string,
    brokerOrderId: string | undefined,
    signal?: AbortSignal,
  ): Promise<TradingOrderReceipt | MissingOrderObservation | null>;
}
export interface OrderDependencies {
  /** Isolated test gateway and synthetic provider. Never inferred from an account name. */
  fixtureSnapshot?: boolean;
  allocationVersion?(row: OrderRecord): string | null;
  collateralSource?(
    accountId: string,
  ):
    | { issue: 'MISSING' | 'INCOMPLETE' | 'PERMISSION' }
    | { value: unknown; policyRevision: number; fixture: boolean }
    | null;
  budget?: {
    assess(order: BudgetOrder): BudgetAssessment | null;
    require(
      order: BudgetOrder,
      expectedPolicyRevision: number | null | undefined,
    ): BudgetAssessment | null;
  };
  repository: OrderRepository;
  gateway: OrderGateway;
  ensureEnabled(): void;
  previewTtlMs(): number;
  now(): number;
  createId(): string;
  createClientId(): string;
  createToken(): string;
  hash(value: unknown): string;
  analyzeWheel(input: Record<string, unknown>): Record<string, unknown>;
  createError(code: string, message: string, status: number): Error;
}
