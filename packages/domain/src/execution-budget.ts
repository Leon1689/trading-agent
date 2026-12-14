import { budgetReceiptState } from './budget-receipt.ts';
/** Explicit personal allocation limits. They are not a broker balance or a margin model. */
export interface ExecutionBudgetPolicy {
  accountId: string;
  currency: 'USD';
  status: 'ACTIVE' | 'PAUSED';
  protection?: {
    pauseAtNavMinor: string;
    maxGrossMinor: string;
    minCashMinor: string;
    maxDrawdownBps: number;
    maxAgeSeconds: number;
  };
  cashLimitMinor: string;
  shareLimits: Array<{ symbol: string; shares: string }>;
  feeReserveMinor: string;
  maxOrdersPerWindow: number;
  windowMs: number;
}
export interface SavedExecutionBudget extends ExecutionBudgetPolicy {
  id: string;
  revision: number;
}
export interface BudgetOrder {
  id: string;
  clientOrderId: string;
  preview?: Record<string, unknown> | null;
  updatedAt?: string;
  status: string;
  submissionStartedAt?: string;
  budgetSubmittedAt?: string;
  brokerOrderId?: string;
  fields: {
    accountId?: string;
    conid?: number;
    expiration?: string;
    type?: 'LIMIT';
    symbol?: string;
    currency?: string;
    assetClass?: 'STOCK' | 'OPTION';
    side?: 'BUY' | 'SELL';
    positionEffect?: 'OPEN' | 'CLOSE';
    quantity?: number;
    limitPrice?: string;
    multiplier?: number;
    right?: 'CALL' | 'PUT';
    strike?: string;
  };
  receipt?: {
    status?: string | null;
    filledQuantity?: string | number | null;
    remainingQuantity?: string | number | null;
    snapshot?: boolean | null;
    [key: string]: unknown;
  } | null;
  budgetCommitment?: BudgetCommitment;
}
export interface BudgetCommitment {
  currency: 'USD';
  cashMinor: string;
  shares: Array<{ symbol: string; quantity: string }>;
  feeReserveMinor: string;
}
export interface BudgetAssessment {
  policyRevision: number;
  accountId: string;
  decision: 'ALLOW' | 'BLOCK';
  reasons: string[];
  usedCashMinor: string;
  nextCashMinor: string;
  cashLimitMinor: string;
  usedShares: Array<{ symbol: string; quantity: string }>;
  nextShares: Array<{ symbol: string; quantity: string; limit: string | null }>;
  ordersInWindow: number;
  maxOrdersPerWindow: number;
  windowMs: number;
  commitment: BudgetCommitment;
  protection?: {
    fingerprint: string;
    source: 'IBKR_PAPER_READ' | 'SYNTHETIC_FIXTURE';
    receivedAt: string;
    expiresAt: string;
    revision: number;
  };
}
export function budgetBlockCode(assessment?: BudgetAssessment | null): string {
  const code = assessment?.reasons.find((value) => /^PROTECTION_[A-Z_]{1,42}$/.test(value));
  return code ?? 'BUDGET_BLOCKED';
}
export class ExecutionBudgetError extends Error {
  readonly code: string;
  readonly status = 409;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ExecutionBudgetError';
    this.code = code;
  }
}
function integer(value: string): bigint {
  if (!/^\d{1,40}$/.test(value))
    throw new ExecutionBudgetError('BUDGET_DATA_UNKNOWN', '预算整数金额或股数无效。');
  return BigInt(value);
}
function positiveCount(value: number | undefined): bigint {
  if (value === undefined || !Number.isSafeInteger(value) || value <= 0)
    throw new ExecutionBudgetError('BUDGET_DATA_UNKNOWN', '订单数量或乘数缺失，无法核对额度。');
  return BigInt(value);
}
/** Limit prices have up to four decimals. Round the total commitment upward to a cent once. */
function totalCents(price: string | undefined, units: bigint): bigint {
  if (!price || !/^\d{1,8}(?:\.\d{1,4})?$/.test(price))
    throw new ExecutionBudgetError('BUDGET_DATA_UNKNOWN', '订单限价或执行价无法核对。');
  const [whole, fraction = ''] = price.split('.');
  if (whole === undefined) throw new ExecutionBudgetError('BUDGET_DATA_UNKNOWN', '价格缺失。');
  const scaled = BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, '0'));
  if (scaled <= 0n) throw new ExecutionBudgetError('BUDGET_DATA_UNKNOWN', '价格必须为正数。');
  return (scaled * units + 99n) / 100n;
}
export function budgetCommitment(order: BudgetOrder, feeReserveMinor: string): BudgetCommitment {
  const fields = order.fields;
  if (fields.currency !== 'USD' || !fields.symbol || !fields.side || !fields.assetClass)
    throw new ExecutionBudgetError('BUDGET_DATA_UNKNOWN', '订单币种或资源身份未知。');
  const quantity = positiveCount(fields.quantity);
  const units =
    fields.assetClass === 'OPTION' ? quantity * positiveCount(fields.multiplier) : quantity;
  let cash = integer(feeReserveMinor);
  const shares: BudgetCommitment['shares'] = [];
  if (fields.assetClass === 'OPTION' && !fields.positionEffect)
    throw new ExecutionBudgetError('BUDGET_DATA_UNKNOWN', '期权开平仓意图未知。');
  if (fields.side === 'BUY') cash += totalCents(fields.limitPrice, units);
  else if (fields.assetClass === 'OPTION' && fields.positionEffect === 'CLOSE') {
    // Selling an owned option closes exposure; proceeds are never credited to the cash pool.
  } else if (fields.assetClass === 'STOCK' || fields.right === 'CALL')
    shares.push({ symbol: fields.symbol, quantity: units.toString() });
  else if (fields.right === 'PUT') cash += totalCents(fields.strike, units);
  else throw new ExecutionBudgetError('BUDGET_DATA_UNKNOWN', '卖出期权类型未知。');
  return { currency: 'USD', cashMinor: cash.toString(), shares, feeReserveMinor };
}
function assertCommitment(order: BudgetOrder, value: BudgetCommitment): void {
  const expected = budgetCommitment(order, value.feeReserveMinor);
  if (
    value.currency !== expected.currency ||
    value.cashMinor !== expected.cashMinor ||
    value.feeReserveMinor !== expected.feeReserveMinor ||
    value.shares.length !== expected.shares.length ||
    value.shares.some(
      (row, index) =>
        row.symbol !== expected.shares[index]?.symbol ||
        row.quantity !== expected.shares[index]?.quantity,
    )
  )
    throw new ExecutionBudgetError('BUDGET_COMMITMENT_INVALID', '固定额度与订单不一致，未放行。');
}
export function committed(order: BudgetOrder): boolean {
  return (
    order.submissionStartedAt !== undefined ||
    order.budgetSubmittedAt !== undefined ||
    order.brokerOrderId !== undefined ||
    order.receipt != null ||
    ['SUBMITTING', 'UNKNOWN', 'AWAITING_BROKER_REPLY', 'ACKNOWLEDGED', 'CANCEL_PENDING'].includes(
      order.status,
    )
  );
}
function addShares(target: Map<string, bigint>, rows: BudgetCommitment['shares']): void {
  for (const row of rows)
    target.set(row.symbol, (target.get(row.symbol) ?? 0n) + integer(row.quantity));
}
/** Filled/partial/unknown actions retain allocation; only positively unfilled termination releases it. */
export function assessExecutionBudget(
  policy: SavedExecutionBudget,
  orders: readonly BudgetOrder[],
  candidate: BudgetOrder,
  now: number,
): BudgetAssessment {
  if (!Number.isFinite(now) || candidate.fields.accountId !== policy.accountId)
    throw new ExecutionBudgetError('BUDGET_ACCOUNT_MISMATCH', '预算账户或时钟无法核对。');
  const reasons: string[] = [];
  if (policy.status !== 'ACTIVE') reasons.push('BUDGET_PAUSED');
  let usedCash = 0n;
  let frequency = 0;
  const usedShares = new Map<string, bigint>();
  const identities = new Set<string>();
  const clientIds = new Set<string>();
  for (const row of orders) {
    if (row.fields.accountId !== policy.accountId)
      throw new ExecutionBudgetError('BUDGET_ACCOUNT_MISMATCH', '预算查询包含其他账户。');
    if (identities.has(row.id) || clientIds.has(row.clientOrderId))
      throw new ExecutionBudgetError('BUDGET_DUPLICATE_ORDER', '预算订单身份重复，须先对账。');
    identities.add(row.id);
    clientIds.add(row.clientOrderId);
    if (row.id === candidate.id || !committed(row)) continue;
    const started =
      (row.budgetSubmittedAt ?? row.submissionStartedAt)
        ? Date.parse(row.budgetSubmittedAt ?? row.submissionStartedAt ?? '')
        : NaN;
    if (!Number.isFinite(started) || started > now) reasons.push('BUDGET_ORDER_TIME_UNKNOWN');
    else if (started > now - policy.windowMs) frequency += 1;
    const observation = budgetReceiptState(row);
    if (!observation.consistent) reasons.push('BUDGET_RECEIPT_QUANTITY_UNKNOWN');
    if (observation.releasesAllocation) continue;
    const demand = row.budgetCommitment;
    if (!demand)
      throw new ExecutionBudgetError(
        'BUDGET_LEGACY_COMMITMENT_UNKNOWN',
        '既有已提交订单缺少固定额度记录，须单独对账迁移；不能猜测手续费或忽略占用。',
      );
    assertCommitment(row, demand);
    usedCash += integer(demand.cashMinor);
    addShares(usedShares, demand.shares);
  }
  if (!budgetReceiptState(candidate).consistent) reasons.push('BUDGET_RECEIPT_QUANTITY_UNKNOWN');
  const demand = candidate.budgetCommitment ?? budgetCommitment(candidate, policy.feeReserveMinor);
  assertCommitment(candidate, demand);
  const nextCash = usedCash + integer(demand.cashMinor);
  if (nextCash > integer(policy.cashLimitMinor)) reasons.push('BUDGET_CASH_LIMIT');
  const nextShares = new Map(usedShares);
  addShares(nextShares, demand.shares);
  const limits = new Map(policy.shareLimits.map((row) => [row.symbol, integer(row.shares)]));
  const shares = [...nextShares]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([symbol, amount]) => {
      const limit = limits.get(symbol);
      if (limit === undefined || amount > limit) reasons.push(`BUDGET_SHARE_LIMIT:${symbol}`);
      return { symbol, quantity: amount.toString(), limit: limit?.toString() ?? null };
    });
  // A warning reply continues the same submission and must not count as a second order.
  const candidateSubmitted = committed(candidate);
  const candidateStarted =
    (candidate.budgetSubmittedAt ?? candidate.submissionStartedAt)
      ? Date.parse(candidate.budgetSubmittedAt ?? candidate.submissionStartedAt ?? '')
      : NaN;
  if (candidateSubmitted && (!Number.isFinite(candidateStarted) || candidateStarted > now))
    reasons.push('BUDGET_ORDER_TIME_UNKNOWN');
  const candidateInWindow =
    !candidateSubmitted ||
    !Number.isFinite(candidateStarted) ||
    candidateStarted > now - policy.windowMs;
  const ordersInWindow = frequency + (candidateInWindow ? 1 : 0);
  if (ordersInWindow > policy.maxOrdersPerWindow) reasons.push('BUDGET_FREQUENCY_LIMIT');
  return {
    policyRevision: policy.revision,
    accountId: policy.accountId,
    decision: reasons.length ? 'BLOCK' : 'ALLOW',
    reasons: [...new Set(reasons)],
    usedCashMinor: usedCash.toString(),
    nextCashMinor: nextCash.toString(),
    cashLimitMinor: policy.cashLimitMinor,
    usedShares: [...usedShares].map(([symbol, quantity]) => ({
      symbol,
      quantity: quantity.toString(),
    })),
    nextShares: shares,
    ordersInWindow,
    maxOrdersPerWindow: policy.maxOrdersPerWindow,
    windowMs: policy.windowMs,
    commitment: demand,
  };
}
