import { comparePositions } from './allocation-funding.ts';
import type { FundingIssue } from './allocation-funding.ts';
import type { AccountSnapshot } from './accounts.ts';
import { settledHistory } from './execution-protection.ts';
import { valueProtectionSnapshot } from './execution-valuation.ts';
import type { OrderRecord } from './order-state.ts';
import type {
  AllocationConfiguration,
  AllocationSnapshot,
  AllocationCalculation,
} from './strategy-allocation.ts';
import { TradingError } from './trading-error.ts';

interface Balances {
  netMinor: string;
  cashMinor: string;
  settledMinor: string;
  availableMinor: string;
  freeMinor: string;
}
interface Observation extends Balances {
  snapshotId: string;
  receivedAt: string;
  oldestAt: string;
  expiresAt: string;
  grossMinor: string;
  source: 'IBKR_PAPER_READ' | 'SYNTHETIC_FIXTURE';
}
export function compareTrackedBalances(
  latest: Observation,
  previous?: Observation | null,
): Balances | null {
  if (!previous || previous.source !== latest.source) return null;
  const delta = (key: keyof Balances): string =>
    String(BigInt(latest[key]) - BigInt(previous[key]));
  return {
    netMinor: delta('netMinor'),
    cashMinor: delta('cashMinor'),
    settledMinor: delta('settledMinor'),
    availableMinor: delta('availableMinor'),
    freeMinor: delta('freeMinor'),
  };
}
export function trackingBalances(
  snapshot: AccountSnapshot,
  plan: AllocationConfiguration,
  orders: OrderRecord[],
  now: number,
  candidateId?: string,
): { observation: Observation | null; issues: string[] } {
  if (
    !(
      (snapshot.mode === 'synthetic' &&
        snapshot.inputAuthority === 'SYNTHETIC_FIXTURE' &&
        snapshot.environment !== 'LIVE' &&
        snapshot.environment !== 'LOCAL_SIM') ||
      (snapshot.mode === 'live' &&
        snapshot.inputAuthority === 'BROKER_REPORTED' &&
        snapshot.environment === 'PAPER' &&
        snapshot.source === 'ibkr' &&
        snapshot.accessMode === 'READ_ONLY')
    ) ||
    snapshot.accountId !== plan.accountId ||
    snapshot.data.accountId !== plan.accountId ||
    snapshot.immutable !== true ||
    snapshot.revision !== 1 ||
    plan.environment !== 'PAPER' ||
    plan.currency !== 'USD'
  )
    return { issues: ['SOURCE'], observation: null };
  const checked = valueProtectionSnapshot(
    snapshot,
    { maxAgeSeconds: plan.maxSnapshotAgeSeconds },
    now,
  );
  if (!checked.value) return { issues: checked.issues, observation: null };
  const issues: string[] = [...checked.issues];
  const value = checked.value;
  if (!settledHistory(orders, candidateId, plan.accountId, value)) issues.push('LOCAL_ORDERS');
  if (value.net < BigInt(plan.pauseBelowNavMinor)) issues.push('PAUSE_LINE');
  if (value.free < BigInt(plan.cashReserveMinor)) issues.push('BUFFER');
  return {
    issues,
    observation: {
      snapshotId: snapshot.id,
      source: snapshot.mode === 'synthetic' ? 'SYNTHETIC_FIXTURE' : 'IBKR_PAPER_READ',
      receivedAt: new Date(value.received).toISOString(),
      oldestAt: new Date(value.oldest).toISOString(),
      expiresAt: new Date(value.expires).toISOString(),
      grossMinor: String(value.gross),
      netMinor: String(value.net),
      cashMinor: String(value.cash),
      settledMinor: String(value.settled),
      availableMinor: String(value.available),
      freeMinor: String(value.free),
    },
  };
}
/** A tracking change does not book future sales, FX, deposits or fees as cash. */
export function checkTrackingCoverage(
  plan: AllocationConfiguration,
  declared: AllocationSnapshot,
  source: AccountSnapshot,
  value: Observation,
  calc: AllocationCalculation,
): string {
  if (
    declared.accountId !== source.accountId ||
    source.id !== value.snapshotId ||
    declared.currency !== 'USD' ||
    declared.cashMinor !== value.cashMinor
  )
    throw new TradingError('TRACKING_BALANCE', '账户现金或身份与资金计划不符。', 409);
  if (
    declared.openStockOrders ||
    (calc.mixedReservations && BigInt(calc.mixedReservations.orderCashMinor) > 0n)
  )
    throw new TradingError('TRACKING_ORDERS', '挂单和当前计划义务需要先核对。', 409);
  const issues = new Set<FundingIssue>();
  const positions = comparePositions(
    {
      positions: source.data.positions,
      snapshot: declared,
      completePositions: true,
      cash: [
        {
          currency: 'USD',
          cash: String(source.data.cash?.[0]?.cash ?? ''),
          settledCash: null,
          asOf: null,
        },
      ],
    },
    issues,
  );
  if (issues.size || positions.navMinor !== value.netMinor)
    throw new TradingError('TRACKING_HOLDINGS', '计划持仓和账户记录不符，或估值依据不足。', 409);
  const outflows = calc.adjustments.reduce(
    (s, line) =>
      s + BigInt(line.feeMinor) + (line.side === 'BUY' ? BigInt(line.notionalMinor) : 0n),
    BigInt(plan.cashReserveMinor) + BigInt(calc.mixedReservations?.plannedDeliveryCashMinor ?? '0'),
  );
  const obligation = BigInt(calc.mixedReservations?.deliveryCashMinor ?? '0');
  if (
    BigInt(plan.capitalMinor) > BigInt(value.netMinor) ||
    outflows > BigInt(value.freeMinor) ||
    outflows + obligation > BigInt(value.settledMinor) ||
    outflows + obligation > BigInt(value.cashMinor)
  )
    throw new TradingError('TRACKING_LIMIT', '核对到的净值或可支配现金不能覆盖计划与费用。', 409);
  return String(outflows);
}
