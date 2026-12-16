import type { ExecutionNamespace, ExecutionResolutionRecord } from './execution-observations.ts';
import type { CashReconciliationRow, CashMovement } from './cash-reconciliation.ts';
import type { OpeningCoverageStatus } from './ledger-opening-coverage.ts';
export type ReconciliationScalar = string | number | null;
export interface ObservedOrder {
  accountId?: string | null;
  account?: string | null;
  acct?: string | null;
  orderId?: ReconciliationScalar;
  clientOrderId?: string | null;
  order_ref?: string | null;
  instrumentId?: ReconciliationScalar;
  conid?: ReconciliationScalar;
  quantity?: ReconciliationScalar;
  totalSize?: ReconciliationScalar;
  filledQuantity?: ReconciliationScalar;
  remainingQuantity?: ReconciliationScalar;
  side?: string | null;
  currency?: string | null;
  status?: string | null;
}
export type ComparisonStatus =
  'MATCH' | 'DIFFERENCE' | 'UNRESOLVED' | 'CONFLICT' | 'LOCAL_ONLY' | 'SNAPSHOT_ONLY';
export interface OrderComparison {
  intentId: string | null;
  orderId: string | null;
  clientOrderId: string | null;
  instrumentId: string | null;
  side: string | null;
  currency: string | null;
  brokerStatus: string | null;
  localStatus: string | null;
  brokerQuantity: string | null;
  localQuantity: string | null;
  brokerFilled: string | null;
  localFilled: string | null;
  brokerRemaining: string | null;
  localRemaining: string | null;
  status: ComparisonStatus;
  issues: string[];
}

export interface StatementLink {
  ledgerEventId: string;
  cashEventId: string;
  executionId: string | null;
  instrumentId: string;
}
export interface OpeningComparison {
  symbol: string;
  throughDate: string | null;
  status: OpeningCoverageStatus;
  openingNet: string | null;
  recordedNet: string | null;
  overlappingTradeIds: string[];
  unmappedTrades: number;
}
export interface EventComparison {
  symbol: string;
  tradeId: string;
  eventId: string;
  kind: 'OPTION_OPEN' | 'OPTION_CLOSE' | 'DELIVERY' | 'LONG_OPEN' | 'LONG_CLOSE' | 'LONG_EXPIRY';
  day: string;
  units: 'CONTRACTS' | 'SHARES';
  quantity: string;
  side: 'BUY' | 'SELL' | 'NONE';
  contractRef: string | null;
  sourceRef: string;
  netUsd: string;
  link: StatementLink | null;
  bookedNet: string | null;
  executionNet: string | null;
  status: 'MATCH_DECLARED' | 'DIFFERENCE' | 'UNRESOLVED' | 'NOT_LINKED';
  issues: string[];
}
export interface CashCoverage {
  currency: string | null;
  observedCash: string | null;
  settledCash: string | null;
  at: string | null;
  status:
    | CashReconciliationRow['status']
    | 'NO_STATEMENT'
    | 'AMBIGUOUS_CURRENCY'
    | 'CLOSING_TIME_MISMATCH';
}
export interface FixedComparison {
  snapshotHash: string;
  ledgerHash: string;
  ordersHash: string;
  bindingsHash: string;
  brokerOrders: OrderComparison[];
  orderCoverage: 'COMPLETE' | 'PARTIAL' | 'UNAVAILABLE';
  openings: OpeningComparison[];
  events: EventComparison[];
  cashCoverage: CashCoverage[];
  observations: StatementObservationItem[];
  conflicts: number;
}
export interface StatementIdentity extends ExecutionNamespace {
  kind: 'CASH_MOVEMENT';
  authority: 'USER_DECLARED';
  accountId: string;
  source: string;
  sourceMode: string;
  inputAuthority: string;
  currency: string;
  eventId: string;
}
export interface StatementObservation {
  key: string;
  revision: number;
  identity: StatementIdentity;
  variants: {
    fingerprint: string;
    facts: CashMovement;
    firstReportId: string;
    snapshotId: string;
    snapshotRevision: number;
  }[];
}
export interface StatementObservationItem extends StatementObservation {
  resolution?: ExecutionResolutionRecord;
  submitted: CashMovement[];
}
