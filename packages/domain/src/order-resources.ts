import type { OrderRecord } from './order-state.ts';

/**
 * Approvals and draft edits do not consume resources. Once submitted, every
 * observation remains relevant, including cancellation and partial/unknown fills.
 * A terminal order is not silently dropped: its fill may already affect the
 * cash or shares used by an outstanding confirmation card.
 */
export function orderResourceState(
  accountId: string,
  candidateId: string,
  orders: readonly OrderRecord[],
): Array<{ id: string; [key: string]: unknown }> {
  const ids = new Set<string>();
  const clientIds = new Set<string>();
  const result: Array<{ id: string; [key: string]: unknown }> = [];
  for (const row of orders) {
    if (row.fields.accountId !== accountId || ids.has(row.id) || clientIds.has(row.clientOrderId))
      throw new OrderResourceError('ACCOUNT_RESOURCE_IDENTITY', '账户订单身份冲突，请先对账。');
    ids.add(row.id);
    clientIds.add(row.clientOrderId);
    if (row.id === candidateId) continue;
    if (
      !row.submissionStartedAt &&
      !row.budgetSubmittedAt &&
      !row.brokerOrderId &&
      !row.receipt &&
      ![
        'SUBMITTING',
        'UNKNOWN',
        'AWAITING_BROKER_REPLY',
        'ACKNOWLEDGED',
        'CANCEL_PENDING',
      ].includes(row.status)
    )
      continue;
    const fields = row.fields;
    result.push({
      id: row.id,
      revision: row.revision,
      clientOrderId: row.clientOrderId,
      accountId,
      symbol: fields.symbol ?? null,
      conid: fields.conid ?? null,
      assetClass: fields.assetClass ?? null,
      side: fields.side ?? null,
      positionEffect: fields.positionEffect ?? null,
      quantity: fields.quantity ?? null,
      currency: fields.currency ?? null,
      limitPrice: fields.limitPrice ?? null,
      multiplier: fields.multiplier ?? null,
      right: fields.right ?? null,
      strike: fields.strike ?? null,
      expiration: fields.expiration ?? null,
      status: row.status,
      pendingAction: row.pendingAction ?? null,
      submissionStartedAt: row.submissionStartedAt ?? null,
      brokerOrderId: row.brokerOrderId ?? null,
      receipt: {
        status: row.receipt?.status ?? null,
        filledQuantity: row.receipt?.filledQuantity ?? null,
        remainingQuantity: row.receipt?.remainingQuantity ?? null,
        avgPrice: row.receipt?.avgPrice ?? null,
        snapshot: row.receipt?.snapshot ?? null,
      },
    });
  }
  return result.sort((left, right) => left.id.localeCompare(right.id));
}

export class OrderResourceError extends Error {
  readonly code: string;
  readonly status = 409;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'OrderResourceError';
    this.code = code;
  }
}
