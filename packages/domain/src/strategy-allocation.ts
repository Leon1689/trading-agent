import {
  mixedCoverage,
  type AllocationAsset,
  type AllocationContract,
  type Security,
  type MixedCoverage,
  type MixedReservations,
  type Instrument,
} from './allocation-mixed.ts';
import type { RequestCorrelation, RunDiagnostics } from './run-diagnostics.ts';
import type { AllocationCalendar } from './daily-schedule.ts';
import type { StrategyControlContext } from './strategy-controls.ts';
import type { TaskStrategyVersion } from './trading-task-ports.ts';
import { TradingError } from './trading-error.ts';
import { allocationOrderReservations } from './allocation-order-reservations.ts';
import type {
  AllocationOpenStockOrders,
  AllocationReservationSummary,
} from './allocation-order-reservations.ts';

export interface AllocationSleeve {
  strategyVersionId: string;
  weightBps: number;
  targets: { symbol: string; assetClass?: AllocationAsset; weightBps: number }[];
}
export interface AllocationConfiguration {
  name: string;
  accountId: string;
  environment: 'PAPER';
  currency: 'USD';
  capitalMinor: string;
  pauseBelowNavMinor: string;
  cashReserveMinor: string;
  feePerOrderMinor: string;
  minimumTradeMinor: string;
  maxSnapshotAgeSeconds: number;
  schedule: AllocationCalendar | null;
  sleeves: AllocationSleeve[];
  acknowledgedResearchOnly: true;
}
interface SnapshotEvidence {
  accountId: string;
  currency: 'USD';
  asOf: string;
  source: string;
  authority: 'USER_CONFIRMED_SNAPSHOT';
  cashMinor: string;
  noOpenOrdersOrOtherObligations: boolean;
}
export type AllocationSnapshot = SnapshotEvidence &
  (
    | {
        positions: { symbol: string; quantity: number; priceMinor: string }[];
        completeLongOnlyStocks: true;
        openStockOrders?: AllocationOpenStockOrders;
        mixed?: never;
      }
    | {
        positions: (Security & { assetClass: 'STOCK' | 'ETF' })[];
        completeLongOnlyStocks: false;
        noOpenOrdersOrOtherObligations: false;
        openStockOrders?: never;
        mixed: MixedCoverage;
      }
  );
export interface AllocationPlan extends AllocationConfiguration {
  diagnostics?: RunDiagnostics;
  id: string;
  revision: number;
  state: 'ACTIVE' | 'PAUSED';
  pauseReason: string | null;
  requiredScopes: string[];
  snapshot: AllocationSnapshot | null;
  nextRunAt: string | null;
  lastReportId: string | null;
  createdAt: string;
}
export interface AllocationAdjustment {
  assetClass?: AllocationAsset;
  option?: AllocationContract;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  priceMinor: string;
  notionalMinor: string;
  feeMinor: string;
  estimatedOnly: true;
}
export interface AllocationCalculation {
  mixedReservations?: MixedReservations;
  stockOrderReservations?: AllocationReservationSummary;
  navMinor: string;
  allocatedMinor: string;
  unallocatedMinor: string;
  funds: { strategyVersionId: string; amountMinor: string }[];
  targets: {
    symbol: string;
    assetClass?: AllocationAsset;
    amountMinor: string;
    quantity: number;
  }[];
  adjustments: AllocationAdjustment[];
  skipped: { symbol: string; reason: string }[];
  cashAfterBuysMinor: string;
  projectedCashMinor: string;
}
export interface AllocationReport {
  diagnostics?: RunDiagnostics;
  id: string;
  planId: string;
  planRevision: number;
  accountId: string;
  createdAt: string;
  occurrenceAt: string | null;
  status: 'REVIEW_REQUIRED' | 'PAUSED' | 'BLOCKED';
  reason: string | null;
  configuration: AllocationConfiguration;
  snapshot: AllocationSnapshot | null;
  calculation: AllocationCalculation | null;
  requiredScopes: string[];
  orderSubmitted: false;
}
export interface AllocationRepository {
  transaction<T>(work: () => T): T;
  list(): AllocationPlan[];
  get(id: string): AllocationPlan | null;
  save(plan: Omit<AllocationPlan, 'revision'>, revision: number): AllocationPlan;
  version(id: string): TaskStrategyVersion | null;
  archived(strategyId: string): boolean;
  saveReport(report: AllocationReport): void;
  report(id: string): AllocationReport | null;
  draft(snapshotKey: string, symbol: string, adjustment: AllocationAdjustment): string | null;
  saveDraft(
    snapshotKey: string,
    symbol: string,
    draftId: string,
    adjustment: AllocationAdjustment,
    source: { planId: string; sourceReportId: string; accountId: string },
  ): void;
  audit(
    operation: string,
    planId: string,
    reportId?: string,
    run?: {
      diagnostics: RunDiagnostics;
      status: 'STARTED' | 'OK' | 'FAILED' | 'ABORTED' | 'DRAFTED';
      code?: string;
    },
  ): void;
  notify(report: AllocationReport): void;
}
export interface AllocationDependencies {
  repository: AllocationRepository;
  now(): number;
  createId(): string;
  allowedAccount(accountId: string): boolean;
  schedulingEnabled(): boolean;
  createDraft(
    input: { accountId: string; reportId: string; adjustment: AllocationAdjustment },
    correlation?: RequestCorrelation,
  ): {
    id: string;
  };
}
export type AllocationContext = StrategyControlContext;

/** Exact cents. One consolidated account snapshot; shared symbols are counted once. */
export function calculateAllocation(
  plan: Pick<
    AllocationConfiguration,
    | 'capitalMinor'
    | 'pauseBelowNavMinor'
    | 'cashReserveMinor'
    | 'feePerOrderMinor'
    | 'minimumTradeMinor'
    | 'sleeves'
  >,
  snapshot: Pick<
    AllocationSnapshot,
    'cashMinor' | 'positions' | 'openStockOrders' | 'mixed' | 'asOf'
  >,
  evaluatedAt: string = snapshot.asOf,
): AllocationCalculation {
  const capital = BigInt(plan.capitalMinor);
  const cash = BigInt(snapshot.cashMinor);
  const reserve = BigInt(plan.cashReserveMinor);
  const fee = BigInt(plan.feePerOrderMinor);
  const minimum = BigInt(plan.minimumTradeMinor);
  const reservations = snapshot.openStockOrders
    ? allocationOrderReservations(cash, snapshot.positions, snapshot.openStockOrders)
    : undefined;
  const mixed = snapshot.mixed
    ? mixedCoverage(snapshot.positions, snapshot.mixed, evaluatedAt)
    : undefined;
  const reservedCash = mixed
    ? mixed.deliveryCash + mixed.orderCash
    : BigInt(reservations?.cashReservedMinor ?? '0');
  const nav = snapshot.positions.reduce(
    (value, position) => value + BigInt(position.quantity) * BigInt(position.priceMinor),
    cash + (mixed?.optionValue ?? 0n),
  );
  if (nav < BigInt(plan.pauseBelowNavMinor))
    throw new TradingError('ALLOCATION_PAUSE_LINE', '快照净值低于本人设定的暂停线。', 409);
  if (capital > nav || reserve + reservedCash > cash)
    throw new TradingError('ALLOCATION_FUNDING', '快照不足以覆盖计划资金或现金保留额。', 409);
  const instruments: Instrument[] = mixed?.instruments ?? snapshot.positions;
  const prices = new Map(instruments.map((row) => [row.symbol, row]));
  const amounts = new Map<string, bigint>();
  const funds = plan.sleeves.map((sleeve) => {
    const amount = (capital * BigInt(sleeve.weightBps)) / 10000n;
    for (const target of sleeve.targets) {
      const instrument = prices.get(target.symbol);
      if (instrument && (target.assetClass ?? 'STOCK') !== (instrument.assetClass ?? 'STOCK'))
        throw new TradingError('ALLOCATION_MIXED_IDENTITY', '目标资产类别与快照不一致。', 409);
      if (instrument && instrument.quantity < 0)
        throw new TradingError(
          'ALLOCATION_SHORT_TARGET',
          '空头合约保留履约义务，不能同时按多头目标调仓。',
          409,
        );
      amounts.set(
        target.symbol,
        (amounts.get(target.symbol) ?? 0n) + (amount * BigInt(target.weightBps)) / 10000n,
      );
    }
    return { strategyVersionId: sleeve.strategyVersionId, amountMinor: amount.toString() };
  });

  for (const symbol of amounts.keys()) {
    if (!prices.has(symbol))
      throw new TradingError(
        'ALLOCATION_MISSING_PRICE',
        '所有目标标的均需明确价格；零持仓也须列出。',
        409,
      );
  }
  const allocated = funds.reduce((total, row) => total + BigInt(row.amountMinor), 0n);
  let available = cash - reserve - reservedCash;
  if (mixed) mixed.summary.availableBeforeBuysMinor = String(available);
  let plannedDelivery = 0n;
  let saleNet = 0n;
  const adjustments: AllocationAdjustment[] = [];
  const skipped: { symbol: string; reason: string }[] = [];
  const targets = [...prices.values()]
    .sort((a, b) => Number(!!a.option) - Number(!!b.option) || a.symbol.localeCompare(b.symbol))
    .map((position) => {
      const amount = amounts.get(position.symbol) ?? 0n;
      const price = BigInt(position.priceMinor);
      const option = position.option;
      const unit = price * BigInt(option?.multiplier ?? 1);
      const asset = position.assetClass ? { assetClass: position.assetClass } : {};
      const target = amount / unit;
      if (target > (option ? 1_000_000n : 1_000_000_000n))
        throw new TradingError('ALLOCATION_SIZE_LIMIT', '目标股数超出支持范围。');
      const delta = target - BigInt(position.quantity);
      // A pending order can fill or be cancelled after this snapshot. Do not stack a new
      // adjustment on the same symbol, in either direction, based on that uncertain state.
      const result = {
        symbol: position.symbol,
        ...asset,
        amountMinor: String(amount),
        quantity: Number(target),
      };
      if (mixed?.summary.blockedSymbols.includes(position.symbol) || position.quantity < 0) {
        skipped.push({
          symbol: position.symbol,
          reason: position.quantity < 0 ? 'SHORT_DELIVERY_ONLY' : 'OPEN_MIXED_ORDER',
        });
        return result;
      }
      if (reservations?.blockedSymbols.includes(position.symbol)) {
        skipped.push({ symbol: position.symbol, reason: 'OPEN_STOCK_ORDER' });
        return {
          symbol: position.symbol,
          amountMinor: amount.toString(),
          quantity: Number(target),
        };
      }
      const side = delta > 0n ? 'BUY' : 'SELL';
      let quantity = delta < 0n ? -delta : delta;
      // Sells and pending closes never fund another adjustment. Cover long exercise independently.
      const coverCost =
        side === 'BUY' && option?.right === 'CALL'
          ? BigInt(option.strikeMinor) * BigInt(option.multiplier)
          : 0n;
      const pool = mixed?.shares.get(option?.underlyingSymbol ?? position.symbol);
      const sharesPerUnit =
        side === 'BUY' && option?.right === 'PUT'
          ? option.multiplier
          : side === 'SELL' && !option
            ? 1
            : 0;
      if (side === 'BUY') {
        const affordable = available > fee ? (available - fee) / (unit + coverCost) : 0n;
        if (affordable < quantity) quantity = affordable;
      }
      const shareLimit = pool && sharesPerUnit ? BigInt(pool.free) / BigInt(sharesPerUnit) : null;
      const restricted = shareLimit !== null && shareLimit < quantity;
      if (restricted) quantity = shareLimit;
      const notional = quantity * unit;
      if (delta !== 0n) {
        if (quantity === 0n || notional < minimum || (side === 'SELL' && notional <= fee))
          skipped.push({
            symbol: position.symbol,
            reason:
              quantity === 0n
                ? restricted
                  ? 'PHYSICAL_SHARE_COVER'
                  : 'CURRENT_CASH_ONLY'
                : 'BELOW_MINIMUM_OR_FEES',
          });
        else {
          if (pool && sharesPerUnit) {
            const count = Number(quantity) * sharesPerUnit;
            if (option) pool.plannedDelivery += count;
            else pool.plannedSales += count;
            pool.free -= count;
          }
          adjustments.push({
            ...asset,
            ...(option ? { option } : {}),
            symbol: position.symbol,
            side,
            quantity: Number(quantity),
            priceMinor: price.toString(),
            notionalMinor: notional.toString(),
            feeMinor: fee.toString(),
            estimatedOnly: true,
          });
          if (side === 'BUY') {
            available -= notional + fee + coverCost * quantity;
            plannedDelivery += coverCost * quantity;
          } else saleNet += notional - fee;
          if (restricted) skipped.push({ symbol: position.symbol, reason: 'PHYSICAL_SHARE_COVER' });
          else if (side === 'BUY' && quantity < delta)
            skipped.push({ symbol: position.symbol, reason: 'PARTIAL_CURRENT_CASH_ONLY' });
        }
      }
      return result;
    });
  return {
    ...(reservations ? { stockOrderReservations: reservations } : {}),
    ...(mixed
      ? {
          mixedReservations: {
            ...mixed.summary,
            plannedDeliveryCashMinor: String(plannedDelivery),
            availableAfterBuysMinor: String(available),
          },
        }
      : {}),
    navMinor: nav.toString(),
    allocatedMinor: allocated.toString(),
    unallocatedMinor: (capital - allocated).toString(),
    funds,
    targets,
    adjustments,
    skipped,
    cashAfterBuysMinor: (available + reserve + reservedCash + plannedDelivery).toString(),
    projectedCashMinor: (available + reserve + reservedCash + plannedDelivery + saleNet).toString(),
  };
}
