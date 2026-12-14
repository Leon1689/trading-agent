import { AmendmentJournalSchema } from '../../contracts/src/paper-amendment.ts';
import type {
  AmendmentJournal,
  AmendmentBasis,
  AmendmentSnapshot,
} from '../../contracts/src/paper-amendment.ts';
import { AmendmentReplySchema } from '../../contracts/src/ibkr-amendment.ts';
import { checkAmendment as check, transitionAmendment } from '../../domain/src/paper-amendment.ts';
import type { AmendmentEvent, AmendmentAction } from '../../domain/src/paper-amendment.ts';
import type { OrderRecord } from '../../domain/src/order-state.ts';
import { orderState, legacyOrderStatus, observedOrderState } from '../../domain/src/order-state.ts';
import {
  orderReceiptQuantities,
  preservesObservedFill,
} from '../../domain/src/order-receipt-quantities.ts';
import { budgetCommitment } from '../../domain/src/execution-budget.ts';
import type { AmendmentPorts } from './amendment-checks.ts';

export function outcome(
  response: unknown,
  action: AmendmentAction,
  basis: AmendmentBasis,
  previous: string | null,
): { event: AmendmentEvent; replyId?: string } {
  const unknown = { event: { kind: 'RESULT', stage: 'UNKNOWN' } } as const;
  if (action === 'DECLINE' && Array.isArray(response) && response.length === 0)
    return { event: { kind: 'RESULT', stage: 'DECLINED' } };
  const parsed = AmendmentReplySchema.safeParse(response);
  if (!parsed.success) return unknown;
  if (!Array.isArray(parsed.data))
    return action === 'MODIFY' ? { event: { kind: 'RESULT', stage: 'REJECTED' } } : unknown;
  const v = parsed.data[0];
  if (!v) return unknown;
  if ('id' in v) {
    if (action === 'DECLINE' || v.id === previous) return unknown;
    return { event: { kind: 'WARNING', messages: v.message }, replyId: v.id };
  }
  if (
    v.order_id !== basis.terms.brokerOrderId ||
    (v.local_order_id !== undefined && v.local_order_id !== basis.terms.clientOrderId) ||
    action === 'DECLINE'
  )
    return unknown;
  return {
    event: {
      kind: 'RESULT',
      stage: v.order_status === 'Rejected' ? 'REJECTED' : 'ACKNOWLEDGED',
      brokerStatus: v.order_status,
    },
  };
}

function appliedTerms(row: OrderRecord, basis: AmendmentBasis, o: AmendmentSnapshot): OrderRecord {
  const { terms: t } = basis;
  const receipt = {
    orderId: o.brokerOrderId,
    status: o.status,
    filledQuantity: o.filledQuantity,
    remainingQuantity: o.remainingQuantity,
    snapshot: true,
    observedAt: o.observedAt,
    ...(o.filledQuantity > 0 &&
    o.filledQuantity === Number(row.receipt?.filledQuantity) &&
    row.receipt?.avgPrice != null
      ? { avgPrice: row.receipt.avgPrice }
      : {}),
  };
  const result = orderReceiptQuantities({ fields: row.fields, receipt });
  const previous = orderState(row);
  check(
    row.clientOrderId === o.clientOrderId &&
      row.brokerOrderId === o.brokerOrderId &&
      result.consistent &&
      preservesObservedFill(row, receipt) &&
      (!['FILLED', 'CANCELLED', 'EXPIRED', 'REJECTED'].includes(previous.kind) ||
        (result.terminal && o.status === row.receipt?.status)),
    'AMENDMENT_OBSERVATION',
  );
  const changed = Number(t.targetLimit) === Number(o.limitPrice);
  check(
    changed || (result.terminal && Number(t.fields.limitPrice) === Number(o.limitPrice)),
    'AMENDMENT_UNPROVEN',
  );
  check(
    row.status === 'ACKNOWLEDGED' ||
      (result.terminal && (row.status === 'CANCEL_PENDING' || row.status === 'REJECTED')),
    'AMENDMENT_PENDING',
  );
  const next = {
    ...row,
    receipt,
    approval: null,
    status: legacyOrderStatus(
      observedOrderState(receipt, row.fields.quantity, row.fields.assetClass),
    ),
  };
  if (!changed) return next;
  const fields = { ...row.fields, limitPrice: t.targetLimit };
  const updated: OrderRecord = {
    ...next,
    fields,
    preview: null,
    accountResourceReview: null,
    budgetAssessment: null,
    lastEdit: { at: o.observedAt, fromRevision: row.revision, before: row.fields, after: fields },
  };
  // Keep the original submitted quantity and time. Only now may committed cash fall.
  if (row.budgetCommitment)
    updated.budgetCommitment = budgetCommitment(updated, row.budgetCommitment.feeReserveMinor);
  delete updated.expiresAt;
  delete updated.previewHash;
  return updated;
}

/** The public order marker, immutable history and private warning reference share one transaction. */
export function recordAmendment(
  p: AmendmentPorts,
  row: OrderRecord,
  basis: AmendmentBasis,
  event: AmendmentEvent,
  replyId?: string,
  observation?: AmendmentSnapshot,
): { row: OrderRecord; journal: AmendmentJournal } {
  const { orders: d } = p;
  const prior = p.latest(row);
  const amendment = transitionAmendment(row.amendment, event, new Date(d.now()).toISOString());
  const next = observation ? appliedTerms(row, basis, observation) : row;
  const updated = d.repository.save(row.id, { ...next, amendment }, row.revision);
  const body = {
    orderId: updated.id,
    accountId: updated.fields.accountId,
    orderRevision: updated.revision,
    amendment: updated.amendment,
    basis,
    gatewayKey: p.key(),
    replyId: replyId ?? null,
    previousHash: prior?.hash ?? null,
  };
  const journal = AmendmentJournalSchema.parse({ ...body, hash: d.hash(body) });
  p.save(journal);
  return { row: updated, journal };
}
