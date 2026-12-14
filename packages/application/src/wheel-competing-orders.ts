import type { OrderDependencies, OrderRecord } from '../../domain/src/order-state.ts';
import { orderReceiptQuantities } from '../../domain/src/order-receipt-quantities.ts';
import { OrderResourceError } from '../../domain/src/order-resources.ts';
import { RecordedWheelSchema, PreviewFeeSchema } from '../../contracts/src/order-resources.ts';
import { validateWheelInput } from '../../contracts/src/wheel-analysis.ts';
import { wheelOrderResources } from '../../domain/src/wheel-order-resources.ts';
import { analyzeWheelDomain } from '../../domain/src/wheel-analysis.ts';
import { wheelCollateralView } from './wheel-collateral.ts';
import { wheelFreshness } from '../../domain/src/wheel-freshness.ts';

function reject(): never {
  throw new OrderResourceError(
    'WHEEL_COMMITMENT_CONFLICT',
    '本次拟单可能占用已有 Wheel 担保。请核对全部挂单、已结算现金、费用与股份。',
  );
}
function exact(value: unknown): bigint {
  const raw = String(value);
  if (!/^\d{1,18}(?:\.\d{1,6})?$/.test(raw)) reject();
  const [integer = '', fraction = ''] = raw.split('.');
  return BigInt(integer) * 1000000n + BigInt(fraction.padEnd(6, '0'));
}
function knownCommission(row: OrderRecord): bigint | null {
  const preview = row.preview;
  const quote = preview?.whatIf;
  if (!quote || typeof quote !== 'object') return null;
  const amount: unknown = Reflect.get(quote, 'amount');
  if (!amount || typeof amount !== 'object' || !Object.hasOwn(amount, 'commission')) return null;
  const parsed = PreviewFeeSchema.safeParse(preview);
  if (!parsed.success) return feeConflict();
  return exact(parsed.data.whatIf.amount.commission);
}
function feeConflict(): never {
  throw new OrderResourceError(
    'WHEEL_PREVIEW_FEES',
    '预览费用缺少可核对的美元口径，或预计总费用低于预览。请核实后重新生成确认卡。',
  );
}
// The estimate is one total for this review. Known commissions provide a floor,
// not an amount to add to the declared total a second time.
export function verifyPutFee(
  row: OrderRecord,
  declared: unknown,
  orders: readonly OrderRecord[],
  working: ReadonlySet<string>,
): void {
  if (row.fields.right !== 'PUT') return;
  let floor = knownCommission(row) ?? 0n;
  for (const prior of orders) {
    if (prior.id === row.id || !working.has(prior.id) || orderReceiptQuantities(prior).terminal)
      continue;
    const fee = knownCommission(prior);
    if (fee !== null) floor += fee;
  }
  if (exact(declared) < floor) feeConflict();
}
function buyCost(row: OrderRecord): bigint {
  const fee = PreviewFeeSchema.safeParse(row.preview);
  if (!fee.success || row.fields.currency !== 'USD') reject();
  const multiplier = row.fields.assetClass === 'OPTION' ? row.fields.multiplier : 1;
  if (!multiplier || !row.fields.quantity) reject();
  return (
    exact(row.fields.limitPrice) * BigInt(row.fields.quantity) * BigInt(multiplier) +
    exact(fee.data.whatIf.amount.commission)
  );
}
function sharesOrCash(row: OrderRecord, stock: boolean): boolean {
  return stock
    ? row.fields.assetClass === 'STOCK' && row.fields.side === 'SELL'
    : row.fields.side === 'BUY';
}

/** Reverse race: a later share sale or purchase must not consume existing Wheel collateral.
 * Rebuild the latest applicable reviewed headroom. A bound statement may replace the old base.
 * Neither this check nor the statement reader has a broker or approval capability.
 */
export function competingWheelVersion(
  context: Pick<OrderDependencies, 'collateralSource' | 'hash' | 'now'>,
  candidate: OrderRecord,
  orders: readonly OrderRecord[],
  submitted: ReadonlySet<string>,
): string | null {
  const stock = sharesOrCash(candidate, true);
  if (!stock && !sharesOrCash(candidate, false)) return null;
  const right = stock ? 'CALL' : 'PUT';
  const relevant = orders.filter(
    (row) => submitted.has(row.id) && (!stock || row.fields.symbol === candidate.fields.symbol),
  );
  const anchors = relevant.filter(
    (row) =>
      row.fields.assetClass === 'OPTION' &&
      row.fields.side === 'SELL' &&
      row.fields.positionEffect === 'OPEN' &&
      row.fields.right === right &&
      !orderReceiptQuantities(row).releasesAllocation,
  );
  const contextRow = { ...candidate, fields: { ...candidate.fields, right } } satisfies OrderRecord;
  const local = wheelOrderResources(contextRow, orders);
  const source = wheelCollateralView(context, contextRow, orders, local);
  // A complete fixed observation can identify a pre-existing short even if this
  // installation has never submitted the opening trade.
  if (!anchors.length && (source?.status !== 'READY' || !source.obligations.length)) return null;
  if (source?.status === 'REVIEW_REQUIRED') reject();
  const resources = source ? local : wheelOrderResources(contextRow, orders, true);
  const optionIds = new Set(
    resources.items.filter((item) => item.kind !== 'STOCK_SELL').map((item) => item.orderId),
  );
  const active = anchors.filter((row) => optionIds.has(row.id));
  if (!active.length && source && !source.obligations.length) return source.binding.digest;
  if (resources.unresolved) reject();
  const debit = stock ? exact(candidate.fields.quantity) : buyCost(candidate);
  let available: bigint;
  if (source) {
    const represented = new Set(source.represented.map((item) => item.orderId));
    available = stock
      ? exact(source.availableShares)
      : exact(source.grossForPuts) - exact(source.putDemand);
    for (const item of resources.items) {
      if (represented.has(item.orderId)) continue;
      if (item.kind === 'STOCK_SELL') available -= exact(item.quantity);
      else {
        if (!item.multiplier) reject();
        const shares = BigInt(item.multiplier) * BigInt(item.quantity);
        available -= stock ? shares * 1000000n : shares * exact(item.strike);
      }
    }
    let buffer = 0n;
    let fees = 0n;
    let minimum = 0n;
    for (const row of active) {
      const entry = RecordedWheelSchema.safeParse(row.wheel);
      if (!entry.success) reject();
      const { snapshotBinding: _previous, ...input } = entry.data.input;
      const parsed = validateWheelInput(input);
      if (
        !parsed.success ||
        wheelFreshness({
          ...parsed.data.dataQuality,
          asOf: source.binding.asOf,
          checkedAt: new Date(context.now()).toISOString(),
        }).status !== 'PASS'
      )
        reject();
      if (!stock) {
        const amount = exact(parsed.data.cashBuffer);
        if (amount > buffer) buffer = amount;
        minimum += knownCommission(row) ?? 0n;
        const estimate = exact(parsed.data.estimatedFees);
        if (estimate > fees) fees = estimate;
      }
    }
    if (available - buffer - (minimum > fees ? minimum : fees) < debit) reject();
    return source.binding.digest;
  }
  // A manual review must already cover all earlier short openings. Additional share
  // reservations created afterwards are subtracted once, without reusing a linked ID.
  const anchor = [...active].sort((a, b) =>
    String(b.submissionStartedAt).localeCompare(String(a.submissionStartedAt)),
  )[0];
  if (!anchor) reject();
  const entry = RecordedWheelSchema.safeParse(anchor.wheel);
  if (!entry.success || entry.data.input.snapshotBinding !== undefined) reject();
  const parsed = validateWheelInput(entry.data.input);
  if (!parsed.success) reject();
  const check = analyzeWheelDomain({
    ...parsed.data,
    dataQuality: { ...parsed.data.dataQuality, checkedAt: new Date(context.now()).toISOString() },
  });
  if (check.decision !== 'ALLOW' || check.strategy !== (stock ? 'CC' : 'CSP')) reject();
  const linked = new Set(entry.data.resourceLinks.map((link) => link.orderId));
  available = stock
    ? exact(check.position.availableShares) - exact(check.position.proposedShares)
    : exact(check.cashCoverage.remaining);
  for (const item of resources.items) {
    if (item.orderId === anchor.id || linked.has(item.orderId)) continue;
    if (item.kind !== 'STOCK_SELL') reject();
    available -= exact(item.quantity);
  }
  if (
    resources.recheckAfter &&
    Date.parse(resources.recheckAfter) > Date.parse(check.freshness.asOf ?? '')
  )
    reject();
  if (debit > available) reject();
  return context.hash({ anchor: anchor.id, version: anchor.revision });
}
