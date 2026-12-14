import type { z } from 'zod';
import type { OrderStateSchema } from '../../../../../packages/contracts/src/orders.ts';

/** The API's validated discriminated state, not its legacy storage status, drives actions. */
export function orderPresentation(order: {
  status: string;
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
  const kind = state?.kind ?? order.status;
  return {
    kind,
    editable: ['NEEDS_INPUT', 'READY', 'PREVIEWED'].includes(kind),
    canReviewSubmit: state?.kind === 'PREVIEWED',
    canReviewReply: state?.kind === 'AWAITING_BROKER_REPLY',
    canReviewCancel: state?.kind === 'ACKNOWLEDGED' || state?.kind === 'PARTIALLY_FILLED',
    canRefresh: [
      'SUBMITTING',
      'UNKNOWN',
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
      'ACKNOWLEDGED',
      'PARTIALLY_FILLED',
      'CANCEL_PENDING',
    ].includes(kind),
  };
}
