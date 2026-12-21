import { receiptEvidenceMatches } from './order-receipt-quantities.ts';
import { orderState } from './order-state.ts';
import type { OrderRecord } from './order-state.ts';
import { orderResourceState, OrderResourceError } from './order-resources.ts';

export interface WheelOrderResourceLink {
  orderId: string;
  orderRevision: number;
  resourceId: string;
}
export interface WheelOrderResource {
  orderId: string;
  orderRevision: number;
  clientOrderId: string;
  brokerOrderId: string | null;
  kind: 'CC' | 'CSP' | 'STOCK_SELL';
  symbol: string;
  currency: string;
  quantity: number;
  multiplier: number | null;
  strike: string | null;
  state: string;
}
export interface WheelOrderResources {
  items: WheelOrderResource[];
  recheckAfter: string | null;
  unresolved: boolean;
}
function fail(message: string): never {
  throw new OrderResourceError('WHEEL_ORDER_RESOURCES', message);
}
function decimal(value: unknown): bigint {
  if (typeof value !== 'string' && typeof value !== 'number') fail('占用数量或金额缺失。');
  const text = String(value);
  if (!/^\d{1,14}(?:\.\d{1,6})?$/.test(text)) fail('占用数量或金额不能精确核对。');
  const [whole = '', fraction = ''] = text.split('.');
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A broker observation may disagree with the order; never reduce that conflict to its old size. */
function quantitiesConsistent(row: OrderRecord): boolean {
  const receipt = row.receipt;
  if (!receipt) return true;
  if (!receiptEvidenceMatches(row)) return false;
  try {
    const total = decimal(row.fields.quantity);
    const filled = receipt.filledQuantity == null ? null : decimal(receipt.filledQuantity);
    const remaining = receipt.remainingQuantity == null ? null : decimal(receipt.remainingQuantity);
    if ((filled !== null && filled > total) || (remaining !== null && remaining > total))
      return false;
    if (
      row.fields.assetClass === 'OPTION' &&
      [total, filled, remaining].some((value) => value !== null && value % 1000000n !== 0n)
    )
      return false;
    const terminalSnapshot =
      receipt.snapshot === true &&
      ['Filled', 'Cancelled', 'Canceled', 'Expired', 'Rejected'].includes(receipt.status ?? '');
    if (terminalSnapshot) {
      // A cancellation can remove the unfilled remainder; it cannot erase a known fill.
      if (filled === null || remaining !== 0n) return false;
      return receipt.status !== 'Filled' || filled === total;
    }
    if (filled === null && remaining === null) return true;
    if (receipt.snapshot === true || (filled !== null && remaining !== null))
      return filled !== null && remaining !== null && filled + remaining === total;
    return true;
  } catch (error) {
    if (error instanceof OrderResourceError) return false;
    throw error;
  }
}

/** Local working orders are a lower bound, not a substitute for a complete broker snapshot. */
export function wheelOrderResources(
  candidate: OrderRecord,
  orders: readonly OrderRecord[],
  retainUnsettledFills = false,
): WheelOrderResources {
  const accountId = candidate.fields.accountId;
  if (!accountId) fail('订单缺少账户。');
  const submitted = new Set(
    orderResourceState(accountId, candidate.id, orders).map((value) => Reflect.get(value, 'id')),
  );
  const result: WheelOrderResources = { items: [], recheckAfter: null, unresolved: false };
  let latest = 0;
  const csp = candidate.fields.right === 'PUT';
  for (const row of orders) {
    if (!submitted.has(row.id)) continue;
    const fields = row.fields;
    if (!fields.symbol || !fields.currency || !fields.quantity) {
      result.unresolved = true;
      continue;
    }
    const relevant = csp || fields.symbol === candidate.fields.symbol;
    if (!relevant) continue;
    if (!quantitiesConsistent(row)) {
      result.unresolved = true;
      continue;
    }
    const rawState = orderState(row);
    const state = rawState.kind === 'AWAITING_HUMAN' ? rawState.previous : rawState;
    const terminal = ['FILLED', 'CANCELLED', 'EXPIRED', 'REJECTED', 'DECLINED'].includes(
      state.kind,
    );
    const filled = row.receipt?.filledQuantity;
    const observedFill = filled !== undefined && filled !== null && decimal(filled) > 0n;
    // Filled quantities must be reflected in the human-reviewed base snapshot, not reserved twice.
    if (terminal || observedFill) {
      const observedAt = typeof row.updatedAt === 'string' ? Date.parse(row.updatedAt) : NaN;
      if (!Number.isFinite(observedAt)) result.unresolved = true;
      else latest = Math.max(latest, observedAt);
    }
    // When a complete account observation is unavailable, a terminal opening fill
    // remains a short position. Only the unfilled remainder has been cancelled.
    const retain =
      terminal &&
      retainUnsettledFills &&
      fields.side === 'SELL' &&
      fields.assetClass === 'OPTION' &&
      fields.positionEffect === 'OPEN' &&
      (csp ? fields.right === 'PUT' : fields.right === 'CALL');
    if (terminal) {
      if (!retain) continue;
      if (row.receipt?.snapshot !== true || filled == null) {
        result.unresolved = true;
        continue;
      }
      if (!observedFill) continue;
    }
    if (
      !fields.side ||
      !fields.assetClass ||
      !fields.positionEffect ||
      (fields.assetClass === 'OPTION' && !fields.right) ||
      (csp && fields.side === 'BUY')
    ) {
      result.unresolved = true;
      continue;
    }
    if (fields.side !== 'SELL') continue;
    let kind: WheelOrderResource['kind'] | null = null;
    let quantity = retain ? Number(filled) : fields.quantity;
    if (!csp && fields.assetClass === 'STOCK') {
      kind = 'STOCK_SELL';
      if (row.receipt?.snapshot === true && observedFill) {
        const remaining = row.receipt.remainingQuantity;
        if (remaining === undefined || remaining === null) {
          result.unresolved = true;
          continue;
        }
        const exactRemaining = decimal(remaining);
        if (decimal(filled) + exactRemaining !== decimal(fields.quantity)) {
          result.unresolved = true;
          continue;
        }
        quantity = Number(exactRemaining) / 1000000;
        if (decimal(quantity) !== exactRemaining) fail('卖股预留数量无法无损表达。');
      }
    } else if (fields.assetClass === 'OPTION' && fields.positionEffect === 'OPEN') {
      if (!csp && fields.right === 'CALL') kind = 'CC';
      if (csp && fields.right === 'PUT') kind = 'CSP';
    }
    if (kind === null || quantity === 0) continue;
    if (kind !== 'STOCK_SELL' && (!fields.multiplier || !fields.strike)) {
      result.unresolved = true;
      continue;
    }
    result.items.push({
      orderId: row.id,
      orderRevision: row.revision,
      clientOrderId: row.clientOrderId,
      brokerOrderId: row.brokerOrderId ?? null,
      kind,
      symbol: fields.symbol,
      currency: fields.currency,
      quantity,
      multiplier: kind === 'STOCK_SELL' ? null : (fields.multiplier ?? null),
      strike: kind === 'STOCK_SELL' ? null : (fields.strike ?? null),
      state: state.kind,
    });
  }
  result.items.sort((left, right) => left.orderId.localeCompare(right.orderId));
  result.recheckAfter = latest ? new Date(latest).toISOString() : null;
  return result;
}

/** Validate links to existing reviewed resources; never add the same resource a second time. */
export function requireWheelOrderResourceLinks(
  resources: WheelOrderResources,
  evidence: Record<string, unknown>,
  links: readonly WheelOrderResourceLink[],
): void {
  if (resources.unresolved) fail('本地订单数量或观测时点未明，请先刷新订单并核对账户快照。');
  if (resources.recheckAfter) {
    const quality = evidence.dataQuality;
    const asOf =
      object(quality) && typeof quality.asOf === 'string' ? Date.parse(quality.asOf) : NaN;
    if (!Number.isFinite(asOf) || asOf < Date.parse(resources.recheckAfter))
      fail('账户证据早于已知成交/终态观测，请刷新股份、现金和全部义务；不能再次扣减已反映的成交。');
  }
  const required = new Map(resources.items.map((item) => [item.orderId, item]));
  const seen = new Set<string>();
  const groups = new Map<
    string,
    { resource: Record<string, unknown>; demand: bigint; kind: string }
  >();
  for (const link of links) {
    const item = required.get(link.orderId);
    if (!item || seen.has(link.orderId) || item.orderRevision !== link.orderRevision)
      fail('本地订单关联缺失、重复或已过期，请重新读取占用清单。');
    seen.add(link.orderId);
    const records =
      item.kind === 'STOCK_SELL' ? evidence.stockReservations : evidence.existingObligations;
    const resource = Array.isArray(records)
      ? records.find((row: unknown) => object(row) && row.id === link.resourceId)
      : undefined;
    if (!object(resource) || resource.symbol !== item.symbol)
      fail('关联ID必须指向同标的已有义务或股份预留，不能指向新增候选。');
    if (
      item.kind !== 'STOCK_SELL' &&
      (resource.strategy !== item.kind ||
        resource.currency !== item.currency ||
        decimal(resource.multiplier) !== decimal(item.multiplier) ||
        decimal(resource.strike) !== decimal(item.strike) ||
        resource.standardDeliverableVerified !== true)
    )
      fail('本地期权订单与关联义务的方向、币种、乘数、执行价或交割物不符。');
    const key = `${item.kind}:${link.resourceId}`;
    const group = groups.get(key) ?? { resource, demand: 0n, kind: item.kind };
    group.demand += decimal(item.quantity);
    groups.set(key, group);
  }
  if (seen.size !== required.size) fail('必须逐笔关联本账户已有活动订单，不能将已知占用留空。');
  for (const group of groups.values()) {
    const available =
      group.kind === 'STOCK_SELL' ? group.resource.shares : group.resource.contracts;
    if (decimal(available) < group.demand)
      fail('关联资源数量不足以覆盖全部本地订单；多笔订单关联同一ID时需合计核对。');
  }
}
