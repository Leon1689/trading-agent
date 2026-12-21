import { conflictingExecutions } from './execution-linked-fills.ts';
import {
  canonicalOrderStatus,
  orderIdentityChanged,
  reportedClients,
} from './order-observation.ts';
import { sameCandidateDecimal } from './option-candidate-screen.ts';
import { committed } from './execution-budget.ts';
import type { BudgetOrder, BudgetAssessment } from './execution-budget.ts';
import { orderReceiptQuantities } from './order-receipt-quantities.ts';
import { sourceTime } from './value-account.ts';
import { maximum, notional } from './execution-valuation.ts';
import type { Valuation, ProtectionLimits, ProtectionIssue } from './execution-valuation.ts';

export type Stop = 'NAV_FLOOR' | 'DRAWDOWN';
export function stopAt(net: bigint, peak: bigint, rule: ProtectionLimits): Stop | null {
  if (net <= BigInt(rule.pauseAtNavMinor)) return 'NAV_FLOOR';
  return (peak - net) * 10000n >= peak * BigInt(rule.maxDrawdownBps) ? 'DRAWDOWN' : null;
}
/** Only completed broker observations preceding every component of this
 * valuation can be counted as reflected. Do not net pending trades. */
export function settledHistory(
  rows: readonly BudgetOrder[],
  candidateId: string | undefined,
  account: string,
  value: Valuation,
): boolean {
  const { oldest } = value;
  const clients = new Set<string>();
  const references = reportedClients(value.terminal.values());
  const ids = new Set<string>();
  const brokerIds = new Set<string>();
  for (const row of rows) {
    if (row.fields.accountId !== account || ids.has(row.id) || clients.has(row.clientOrderId))
      return false;
    ids.add(row.id);
    clients.add(row.clientOrderId);
    if (row.id === candidateId || !committed(row)) continue;
    const q = orderReceiptQuantities(row);
    const id = row.brokerOrderId;
    if (
      !id ||
      brokerIds.has(id) ||
      String(row.receipt?.orderId) !== id ||
      !q.consistent ||
      !q.terminal ||
      ['UNKNOWN', 'SUBMITTING', 'AWAITING_BROKER_REPLY', 'CANCEL_PENDING'].includes(row.status)
    )
      return false;
    brokerIds.add(id);
    const reported = value.terminal.get(id);
    if (
      (references.has(row.clientOrderId) && references.get(row.clientOrderId) !== id) ||
      conflictingExecutions(value.fills, row, oldest) ||
      (reported && orderIdentityChanged(reported, row))
    )
      return false;
    if (q.releasesAllocation && !reported) continue;
    if (
      !reported ||
      canonicalOrderStatus(reported.status) !== canonicalOrderStatus(row.receipt?.status) ||
      reported.currency !== 'USD' ||
      ![
        reported.accountId,
        reported.account,
        reported.acct,
        reported.acctId,
        reported.acctcode,
        reported.accountCode,
        reported.account_id,
      ].includes(account) ||
      [reported.instrumentId, reported.conid].every((q) => q == null) ||
      [reported.instrumentId, reported.conid].some(
        (q) => q != null && String(q) !== String(row.fields.conid),
      ) ||
      [reported.clientOrderId, reported.order_ref, reported.orderRef].some(
        (q) => q != null && q !== row.clientOrderId,
      ) ||
      reported.side !== row.fields.side ||
      !sameCandidateDecimal(String(reported.filledQuantity), String(row.receipt?.filledQuantity)) ||
      !sameCandidateDecimal(
        String(reported.totalSize ?? reported.quantity),
        String(row.fields.quantity),
      )
    )
      return false;
    if (q.releasesAllocation) continue;
    const observed = sourceTime(reported.asOf);
    if (observed === null || observed > oldest) return false;
    const changed = sourceTime(row.updatedAt);
    const submitted = sourceTime(row.budgetSubmittedAt ?? row.submissionStartedAt);
    if (
      changed === null ||
      submitted === null ||
      observed < submitted ||
      changed < submitted ||
      changed >= oldest
    )
      return false;
  }
  return true;
}
type Request = { order: BudgetOrder; assessment: BudgetAssessment; commissionMinor: bigint | null };
/** The existing UTC expiration-day cutoff also bounds an otherwise fresh review. */
export function protectionExpiry(value: Valuation, row: BudgetOrder): number {
  if (row.fields.assetClass !== 'OPTION') return value.expires;
  const cutoff = sourceTime(row.fields.expiration + 'T00:00:00Z');
  return cutoff === null ? 0 : Math.min(value.expires, cutoff);
}
function additionalExposure(v: Valuation, row: BudgetOrder, issues: Set<ProtectionIssue>): bigint {
  const f = row.fields;
  if (
    f.currency !== 'USD' ||
    !f.symbol ||
    !Number.isSafeInteger(f.quantity) ||
    !f.quantity ||
    f.quantity <= 0 ||
    f.type !== 'LIMIT' ||
    !f.side ||
    !f.positionEffect ||
    !f.conid ||
    !Number.isSafeInteger(f.conid) ||
    f.conid <= 0
  ) {
    issues.add('TERMS');
    return 0n;
  }
  const units = BigInt(f.quantity);
  const instrument = String(f.conid);
  const stock = v.stocks.get(f.symbol);
  const held = stock?.shares ?? 0n;
  const free = held - (v.pledged.get(f.symbol) ?? 0n);
  if (f.assetClass === 'STOCK') {
    if (
      (stock && stock.instrument !== instrument) ||
      v.options.has(instrument) ||
      [...v.stocks].some(([symbol, s]) => symbol !== f.symbol && s.instrument === instrument)
    )
      issues.add('TERMS');
    if (f.side === 'SELL') {
      if (f.positionEffect !== 'CLOSE' || free < units) issues.add('SHARES');
      return 0n;
    }
    const buy = notional(f.limitPrice, units);
    if (f.positionEffect !== 'OPEN' || buy === null) issues.add('TERMS');
    return buy ?? 0n;
  }
  if (
    f.assetClass !== 'OPTION' ||
    !Number.isSafeInteger(f.multiplier) ||
    !f.multiplier ||
    f.multiplier <= 0 ||
    !f.expiration ||
    !f.right ||
    [...v.stocks.values()].some((s) => s.instrument === instrument)
  ) {
    issues.add('TERMS');
    return 0n;
  }
  const mult = BigInt(f.multiplier);
  const contract = v.options.get(instrument);
  const strike = notional(f.strike, units * mult);
  const premium = notional(f.limitPrice, units * mult);
  if (strike === null || premium === null || protectionExpiry(v, row) <= v.checkedAt) {
    issues.add('TERMS');
    return 0n;
  }
  const clean = (s: string): string =>
    s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  if (
    contract &&
    (contract.symbol !== f.symbol ||
      contract.multiplier !== mult ||
      contract.expires !== f.expiration ||
      contract.right !== f.right ||
      clean(contract.strike) !== clean(f.strike ?? ''))
  )
    issues.add('TERMS');
  if (f.positionEffect === 'CLOSE') {
    if (!contract || (f.side === 'SELL' ? contract.contracts < units : -contract.contracts < units))
      issues.add('TERMS');
    return 0n;
  }
  if (contract && contract.contracts > 0n !== (f.side === 'BUY')) issues.add('TERMS');
  if (f.side === 'SELL' && f.right === 'CALL' && free < units * mult) issues.add('SHARES');
  return maximum(strike, premium);
}
/** Gross stock value plus the larger of option strike notional and mark.
 * Closing orders never fund new orders or restore capacity before settlement. */
export function evaluateProtection(input: {
  accountId: string;
  value: Valuation;
  limits: ProtectionLimits;
  peak: bigint;
  stop: Stop | null;
  orders: readonly BudgetOrder[];
  candidate?: Request;
  issues: ProtectionIssue[];
}): ProtectionIssue[] {
  const { accountId, value, limits, peak, candidate, orders } = input;
  const issues = new Set(input.issues);
  if (!settledHistory(orders, candidate?.order.id, accountId, value)) issues.add('LOCAL_ORDERS');
  const fee = candidate ? BigInt(candidate.assessment.commitment.feeReserveMinor) : 0n;
  if (candidate && (candidate.commissionMinor === null || candidate.commissionMinor > fee))
    issues.add('FEES');
  const stop = input.stop ?? stopAt(value.net - fee, peak, limits);
  if (stop) issues.add(stop);
  const extra = candidate ? additionalExposure(value, candidate.order, issues) : 0n;
  if (value.gross + extra > BigInt(limits.maxGrossMinor)) issues.add('EXPOSURE');
  const required = candidate ? BigInt(candidate.assessment.commitment.cashMinor) : 0n;
  if (value.free - required < BigInt(limits.minCashMinor)) issues.add('BUFFER');
  return [...issues];
}
