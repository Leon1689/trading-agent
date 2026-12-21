import { z } from 'zod';
import {
  CancellableReceiptSchema,
  type OrderStateSchema,
} from '../../../../../packages/contracts/src/orders.ts';

const instant = z.iso.datetime({ offset: true });
export function quoteUpdateTime(raw: unknown, received: unknown): string | null {
  const time = typeof raw === 'number' || typeof raw === 'string' ? String(raw) : '';
  const value = /^[1-9]\d{12}$/.test(time) ? new Date(Number(time)).toISOString() : time;
  const observed = instant.safeParse(value);
  const arrival = instant.safeParse(received);
  if (!observed.success || (arrival.success && Date.parse(value) > Date.parse(arrival.data)))
    return null;
  return value;
}

/** The API's validated discriminated state, not its legacy storage status, drives actions. */
export function orderPresentation(order: {
  status: string;
  reconciliation?: unknown;
  lookupGap?: unknown;
  receipt?: Record<string, unknown> | null;
  state?: z.infer<typeof OrderStateSchema>;
}): {
  kind: string;
  editable: boolean;
  canReviewSubmit: boolean;
  canReviewReply: boolean;
  canReviewCancel: boolean;
  canRefresh: boolean;
  canWatch: boolean;
} {
  const state = order.state?.kind === 'AWAITING_HUMAN' ? order.state.previous : order.state;
  const reported = state?.kind ?? order.status;
  // Older servers projected inactive receipts onto the generic acknowledgement status.
  const missing = !!order.lookupGap || order.reconciliation === 'NOT_FOUND_NOT_PROOF_OF_FAILURE';
  const kind =
    missing &&
    (reported === 'ACKNOWLEDGED' || reported === 'PARTIALLY_FILLED' || reported === 'INACTIVE')
      ? 'UNMATCHED'
      : order.receipt?.status === 'Inactive' &&
          (reported === 'ACKNOWLEDGED' || reported === 'PARTIALLY_FILLED')
        ? 'INACTIVE'
        : reported;
  return {
    kind,
    editable: ['NEEDS_INPUT', 'READY', 'PREVIEWED'].includes(kind),
    canReviewSubmit: state?.kind === 'PREVIEWED',
    canReviewReply: state?.kind === 'AWAITING_BROKER_REPLY',
    canReviewCancel:
      !!state &&
      (kind === 'ACKNOWLEDGED' || kind === 'PARTIALLY_FILLED') &&
      CancellableReceiptSchema.safeParse(order.receipt).success,
    canRefresh: [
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
    ].includes(kind),
    canWatch: [
      'SUBMITTING',
      'UNKNOWN',
      'INACTIVE',
      'UNMATCHED',
      'ACKNOWLEDGED',
      'PARTIALLY_FILLED',
      'CANCEL_PENDING',
    ].includes(kind),
  };
}
