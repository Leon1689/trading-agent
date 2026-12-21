import { indexExecutions, conflictingExecutions } from './execution-linked-fills.ts';
import {
  canonicalOrderStatus,
  reportedClients,
  orderAliasesDisagree,
  orderIdentityChanged,
} from './order-observation.ts';
import { orderReceiptQuantities } from './order-receipt-quantities.ts';
import { orderResourceState } from './order-resources.ts';
import type { OrderRecord } from './order-state.ts';
import type {
  AllocationSnapshot,
  AllocationCalculation,
  AllocationAdjustment,
} from './strategy-allocation.ts';
type Doc = Record<string, unknown>;
export type FundingIssue =
  | 'READ_SCOPE'
  | 'SOURCE'
  | 'TIME'
  | 'CURRENCY'
  | 'CASH'
  | 'FUNDS'
  | 'HOLDINGS'
  | 'OPEN_ORDERS'
  | 'LOCAL_ORDERS'
  | 'NAV'
  | 'PAUSE_LINE'
  | 'DRAFT_REQUIRED'
  | 'DRAFT_TERMS'
  | 'PREVIEW_FEES'
  | 'PREVIEW_REQUIRED'
  | 'PREVIEW_EXPIRED'
  | 'PLAN_STALE'
  | 'RESERVES'
  | 'CONTRACT';
export type FundingInputs = {
  snapshot: AllocationSnapshot;
  calculation: AllocationCalculation;
  line: AllocationAdjustment;
  reserve: string;
  pauseBelow: string;
  cash: readonly {
    currency: string | null;
    cash: string | null;
    settledCash: string | null;
    asOf: string | null;
  }[];
  funds: readonly {
    kind: string;
    currency: string | null;
    value: string | null;
    asOf: string | null;
  }[];
  positions: readonly Doc[];
  orders: readonly Doc[];
  executions: readonly unknown[];
  completePositions: boolean;
  readTime: string | null;
  draft: OrderRecord | null;
  local: OrderRecord[];
};
type Comparison = { planned: number | null; observed: number | null; matches: boolean };
type Difference = {
  cashMinor: string | null;
  settledMinor: string | null;
  availableFundsMinor: string | null;
  buyingPowerMinor: string | null;
  cashAsOf: string | null;
  fundsAsOf: string | null;
  navMinor: string | null;
  cashChangeMinor: string | null;
  navChangeMinor: string | null;
  existingReserveMinor: string;
  requiredMinor: string;
  spendableMinor: string | null;
  residualMinor: string | null;
  draftPrincipalMinor: string | null;
  positions: (Comparison & { symbol: string })[];
  orders: (Comparison & { orderId: string })[];
  otherSubmitted: number;
  unresolved: number;
};
const text = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' && Number.isSafeInteger(value)
      ? String(value)
      : '';
const pattern = /^(-?)(\d{1,30})(?:\.(\d{1,30}))?$/;
function cents(input: unknown): bigint | null {
  const m = pattern.exec(text(input));
  if (!m || /[1-9]/.test(m[3]?.slice(2) ?? '')) return null;
  return BigInt(m[1]! + m[2]! + (m[3] ?? '').padEnd(2, '0').slice(0, 2));
}
function whole(input: unknown): number | null {
  const n = cents(input);
  return n !== null && n % 100n === 0n && Number.isSafeInteger(Number(n / 100n))
    ? Number(n / 100n)
    : null;
}
function string(value: bigint | null): string | null {
  return value === null ? null : String(value);
}
const cashMin = (a: bigint, b: bigint): bigint => (a < b ? a : b);
function valueOfDraft(input: FundingInputs, issues: Set<FundingIssue>): bigint | null {
  const { draft, line, snapshot } = input;
  if (!draft) {
    issues.add('DRAFT_REQUIRED');
    return null;
  }
  const f = draft.fields;
  const option = line.option;
  const price = cents(f.limitPrice);
  if (
    f.accountId !== snapshot.accountId ||
    f.symbol !== (option?.underlyingSymbol ?? line.symbol) ||
    f.side !== line.side ||
    f.positionEffect !== (line.side === 'BUY' ? 'OPEN' : 'CLOSE') ||
    f.type !== 'LIMIT' ||
    price !== BigInt(line.priceMinor) ||
    f.currency !== 'USD' ||
    f.quantity !== line.quantity ||
    f.assetClass !== (option ? 'OPTION' : 'STOCK') ||
    f.expiration !== option?.expiration ||
    f.right !== option?.right ||
    cents(f.strike) !== (option ? BigInt(option.strikeMinor) : null) ||
    f.multiplier !== option?.multiplier
  )
    issues.add('DRAFT_TERMS');
  if (
    !draft.previewHash ||
    !draft.preview ||
    !draft.expiresAt ||
    !f.conid ||
    !f.session ||
    !f.timeInForce ||
    !['PREVIEWED', 'AWAITING_BROKER_REPLY'].includes(draft.status)
  )
    issues.add('PREVIEW_REQUIRED');
  return price !== null && f.quantity && (f.assetClass === 'STOCK' || f.multiplier)
    ? price * BigInt(f.quantity) * BigInt(f.multiplier ?? 1)
    : null;
}
export function comparePositions(
  input: Pick<FundingInputs, 'snapshot' | 'positions' | 'cash' | 'completePositions'> &
    Partial<Pick<FundingInputs, 'draft' | 'line'>>,
  issues: Set<FundingIssue>,
): Pick<Difference, 'positions' | 'navMinor'> {
  const { snapshot, positions, draft, line } = input;
  const expected = new Map(snapshot.positions.map((p) => [p.symbol, p.quantity]));
  for (const opt of snapshot.mixed?.options ?? []) expected.set(opt.symbol, opt.quantity);
  const identities = new Set<string>();
  const current = new Map<string, number>();
  let net = 0n;
  let valid = input.completePositions;
  if (!valid) issues.add('HOLDINGS');
  if (positions.length > 450) {
    issues.add('HOLDINGS');
    valid = false;
  }
  for (const p of positions.slice(0, 450)) {
    const qty = whole(p.quantity);
    const mv = cents(p.marketValue);
    const instrument = text(p.instrumentId ?? p.conid);
    const kind = text(p.assetClass);
    let symbol = text(p.symbol);
    if (
      !instrument ||
      identities.has(instrument) ||
      !symbol ||
      symbol.length > 320 ||
      qty === null ||
      p.currency !== 'USD' ||
      (qty !== 0 && mv === 0n) ||
      (qty === 0 && mv !== 0n) ||
      mv === null ||
      qty < 0 !== mv < 0n
    ) {
      issues.add('HOLDINGS');
      valid = false;
      continue;
    }
    identities.add(instrument);
    if (kind === 'OPT' || kind === 'OPTION') {
      const option = snapshot.mixed?.options.find(
        (q) =>
          (q.symbol === symbol || q.underlyingSymbol === symbol) &&
          q.right === (p.right === 'C' ? 'CALL' : p.right === 'P' ? 'PUT' : p.right) &&
          q.expiration.replaceAll('-', '') === text(p.expiration).replaceAll('-', '') &&
          whole(p.multiplier) === q.multiplier &&
          cents(p.strike) === BigInt(q.strikeMinor),
      );
      if (
        !option ||
        p.adjusted === true ||
        (p.underlyingSymbol != null && p.underlyingSymbol !== option.underlyingSymbol) ||
        (p.settlementType != null && p.settlementType !== 'PHYSICAL') ||
        (p.deliverableShares != null && whole(p.deliverableShares) !== 100)
      )
        issues.add('CONTRACT');
      if (option) symbol = option.symbol;
    } else if (
      !['STK', 'STOCK', 'ETF'].includes(kind) ||
      qty < 0 ||
      snapshot.mixed?.options.some((q) => q.symbol === symbol)
    )
      issues.add('CONTRACT');
    if (
      symbol === line?.symbol &&
      draft?.fields.conid !== undefined &&
      instrument !== String(draft.fields.conid)
    )
      issues.add('CONTRACT');
    if (current.has(symbol)) {
      issues.add('HOLDINGS');
      valid = false;
      continue;
    }
    current.set(symbol, qty);
    net += mv;
  }
  const rows = [...new Set([...expected.keys(), ...current.keys()])].sort().map((symbol) => {
    const planned = expected.get(symbol) ?? null;
    const observed = current.get(symbol) ?? (valid ? 0 : null);
    const matches = planned !== null && planned === observed;
    if (!matches) issues.add('HOLDINGS');
    return { symbol, planned, observed, matches };
  });
  if (rows.length > 650) issues.add('HOLDINGS');
  const cash = cents(input.cash.find((q) => q.currency === 'USD')?.cash);
  return {
    positions: rows.slice(0, 650),
    navMinor: valid && cash !== null && input.cash.length === 1 ? String(net + cash) : null,
  };
}
function compareOrders(
  input: FundingInputs,
  issues: Set<FundingIssue>,
): Pick<Difference, 'orders' | 'otherSubmitted' | 'unresolved'> {
  const { snapshot, orders, local, draft } = input;
  const expected = new Map(
    (snapshot.mixed?.orders ?? snapshot.openStockOrders?.orders ?? []).map((q) => [q.orderId, q]),
  );
  const executions = indexExecutions(input.executions);
  const references = reportedClients(orders.slice(0, 500));
  const closed = new Map<string, Doc>();
  const actual = new Map<string, { remaining: number; row: Doc }>();
  const seen = new Set<string>();
  if (orders.length > 500) issues.add('OPEN_ORDERS');
  for (const row of orders.slice(0, 500)) {
    const key = text(row.orderId);
    const remaining = whole(row.remainingQuantity ?? row.remaining);
    const total = whole(row.totalSize ?? row.quantity);
    const filled = whole(row.filledQuantity ?? row.filled);
    const status = text(row.status);
    if (
      !key ||
      key.length > 160 ||
      key !== key.trim() ||
      seen.has(key) ||
      (row.order_id != null && text(row.order_id) !== key) ||
      orderAliasesDisagree(row) ||
      remaining === null ||
      total === null ||
      filled === null ||
      total <= 0 ||
      remaining < 0 ||
      filled < 0 ||
      filled > total
    ) {
      issues.add('OPEN_ORDERS');
      continue;
    }
    seen.add(key);
    if (
      remaining === 0 &&
      ['Filled', 'Cancelled', 'Canceled', 'Expired', 'Rejected'].includes(status) &&
      (status !== 'Filled' || filled === total)
    ) {
      closed.set(key, row);
      continue;
    }
    if (
      !['Submitted', 'PreSubmitted', 'PendingSubmit', 'PartiallyFilled'].includes(status) ||
      remaining === 0 ||
      filled + remaining !== total
    )
      issues.add('OPEN_ORDERS');
    actual.set(key, { remaining, row });
  }
  const rows = [...new Set([...expected.keys(), ...actual.keys()])].sort().map((orderId) => {
    const plan = expected.get(orderId);
    const item = actual.get(orderId);
    const row = item?.row;
    const matches = !!(
      plan &&
      row &&
      item &&
      item.remaining === plan.remainingQuantity &&
      plan.symbol === text(row.symbol ?? row.ticker) &&
      plan.side === row.side &&
      ['LMT', 'LIMIT'].includes(text(row.orderType ?? row.type)) &&
      cents(row.price ?? row.limitPrice) === BigInt(plan.limitPriceMinor) &&
      row.currency === 'USD' &&
      (!('positionEffect' in plan) || plan.positionEffect === row.positionEffect)
    );
    if (!matches) issues.add('OPEN_ORDERS');
    return {
      orderId,
      planned: plan?.remainingQuantity ?? null,
      observed: item?.remaining ?? null,
      matches,
    };
  });
  const resources = orderResourceState(snapshot.accountId, draft?.id ?? '', local);
  const submitted = new Set(resources.map((r) => r.id));
  let unresolved = 0;
  const brokerIds = new Set<string>();
  for (const order of local) {
    if (!submitted.has(order.id)) continue;
    const verdict = orderReceiptQuantities(order);
    const id = order.brokerOrderId;
    const updatedAt = Date.parse(text(order.updatedAt));
    const before =
      Number.isFinite(updatedAt) &&
      updatedAt <= Date.parse(input.readTime ?? '') &&
      updatedAt <= Date.parse(snapshot.asOf) &&
      updatedAt <= Date.parse(input.cash[0]?.asOf ?? '');
    if (
      !verdict.consistent ||
      order.status === 'UNKNOWN' ||
      order.status === 'SUBMITTING' ||
      order.status === 'AWAITING_BROKER_REPLY' ||
      !id ||
      brokerIds.has(id) ||
      order.receipt?.orderId !== id
    ) {
      unresolved++;
      continue;
    }
    brokerIds.add(id);
    const current = closed.get(id) ?? actual.get(id)?.row;
    if (
      (references.has(order.clientOrderId) && references.get(order.clientOrderId) !== id) ||
      conflictingExecutions(executions, order, Date.parse(input.readTime ?? '')) ||
      (current && orderIdentityChanged(current, order))
    ) {
      unresolved++;
      continue;
    }
    if (verdict.terminal) {
      // A zero-fill cancellation is not consistent with a visible live order or a later fill.
      if (
        actual.has(id) ||
        (current &&
          (canonicalOrderStatus(current.status) !== canonicalOrderStatus(order.receipt?.status) ||
            whole(current.filledQuantity ?? current.filled) === null ||
            whole(current.filledQuantity ?? current.filled) !==
              whole(order.receipt?.filledQuantity) ||
            whole(current.totalSize ?? current.quantity) !== order.fields.quantity))
      ) {
        unresolved++;
        continue;
      }
      if (!verdict.releasesAllocation && !before) unresolved++;
      continue;
    }
    const matched = actual.get(id);
    const orderInfo = expected.get(id);
    const contract = snapshot.mixed?.options.find((p) => p.symbol === orderInfo?.symbol);
    if (
      !matched ||
      !orderInfo ||
      !before ||
      order.receipt?.snapshot !== true ||
      whole(order.receipt.remainingQuantity) !== matched.remaining ||
      order.fields.symbol !== (contract?.underlyingSymbol ?? orderInfo.symbol) ||
      order.fields.assetClass !== (contract ? 'OPTION' : 'STOCK') ||
      order.fields.side !== orderInfo.side ||
      cents(order.fields.limitPrice) !== BigInt(orderInfo.limitPriceMinor) ||
      order.fields.quantity !== whole(matched.row.totalSize ?? matched.row.quantity) ||
      !order.fields.conid ||
      String(order.fields.conid) !== text(matched.row.conid ?? matched.row.instrumentId) ||
      (contract &&
        (contract.right !== order.fields.right ||
          contract.expiration !== order.fields.expiration ||
          contract.multiplier !== order.fields.multiplier ||
          BigInt(contract.strikeMinor) !== cents(order.fields.strike)))
    )
      unresolved++;
  }
  if (unresolved) issues.add('LOCAL_ORDERS');
  return { orders: rows, otherSubmitted: resources.length, unresolved };
}
/** Independent upper bounds. Net available funds never have the same encumbrances deducted twice. */
export function compareAllocationFunds(
  input: FundingInputs,
  issues: Set<FundingIssue>,
): Difference {
  const { calculation, snapshot, funds } = input;
  const observed = input.cash.find((q) => q.currency === 'USD');
  const cash = cents(observed?.cash);
  const settled = cents(observed?.settledCash);
  const available = funds.filter((q) => q.kind === 'AVAILABLE_FUNDS' && q.currency === 'USD');
  const power = funds.filter((q) => q.kind === 'BUYING_POWER' && q.currency === 'USD');
  const availableFunds = available.length === 1 ? cents(available[0]!.value) : null;
  if (input.cash.length !== 1 || !observed) issues.add('CURRENCY');
  if (cash === null || cash !== BigInt(snapshot.cashMinor) || settled === null || settled < 0n)
    issues.add('CASH');
  if (availableFunds === null || availableFunds < 0n) issues.add('FUNDS');
  const holdings = comparePositions(input, issues);
  const nav = holdings.navMinor === null ? null : BigInt(holdings.navMinor);
  if (
    nav === null ||
    nav < BigInt(calculation.allocatedMinor) + BigInt(calculation.unallocatedMinor)
  )
    issues.add('NAV');
  if (nav !== null && nav < BigInt(input.pauseBelow)) issues.add('PAUSE_LINE');
  const mixed = calculation.mixedReservations;
  const encumbered =
    BigInt(mixed?.orderCashMinor ?? calculation.stockOrderReservations?.cashReservedMinor ?? '0') +
    BigInt(mixed?.deliveryCashMinor ?? '0');
  const reserve = BigInt(input.reserve);
  const required = calculation.adjustments.reduce(
    (n, row) => n + BigInt(row.feeMinor) + (row.side === 'BUY' ? BigInt(row.notionalMinor) : 0n),
    BigInt(mixed?.plannedDeliveryCashMinor ?? '0'),
  );
  const free =
    cash === null || settled === null || availableFunds === null || input.cash.length !== 1
      ? null
      : cashMin(cashMin(cash, settled) - encumbered, availableFunds) - reserve;
  if (free !== null && free < required) issues.add('RESERVES');
  return {
    ...holdings,
    ...compareOrders(input, issues),
    cashMinor: string(cash),
    settledMinor: string(settled),
    availableFundsMinor: string(availableFunds),
    buyingPowerMinor: power.length === 1 ? string(cents(power[0]!.value)) : null,
    cashAsOf: observed?.asOf ?? null,
    fundsAsOf: available.length === 1 ? available[0]!.asOf : null,
    cashChangeMinor: cash === null ? null : String(cash - BigInt(snapshot.cashMinor)),
    navChangeMinor: nav === null ? null : String(nav - BigInt(calculation.navMinor)),
    existingReserveMinor: String(encumbered + reserve),
    requiredMinor: String(required),
    spendableMinor: string(free),
    residualMinor: free === null ? null : String(free - required),
    draftPrincipalMinor: string(valueOfDraft(input, issues)),
  };
}
