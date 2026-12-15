import type { z } from 'zod';
import type { OrderStateSchema } from '../../../../../packages/contracts/src/orders.ts';

/** The API's validated discriminated state, not its legacy storage status, drives actions. */
export function orderPresentation(order: {
  status: string;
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
  const kind =
    order.receipt?.status === 'Inactive' &&
    (reported === 'ACKNOWLEDGED' || reported === 'PARTIALLY_FILLED')
      ? 'INACTIVE'
      : reported;
  return {
    kind,
    editable: ['NEEDS_INPUT', 'READY', 'PREVIEWED'].includes(kind),
    canReviewSubmit: state?.kind === 'PREVIEWED',
    canReviewReply: state?.kind === 'AWAITING_BROKER_REPLY',
    canReviewCancel: !!state && (kind === 'ACKNOWLEDGED' || kind === 'PARTIALLY_FILLED'),
    canRefresh: [
      'SUBMITTING',
      'UNKNOWN',
      'INACTIVE',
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
      'ACKNOWLEDGED',
      'PARTIALLY_FILLED',
      'CANCEL_PENDING',
    ].includes(kind),
  };
}
