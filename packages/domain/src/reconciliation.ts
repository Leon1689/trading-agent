import type { LedgerTrade, LongOptionReceipt } from './options-ledger-types.ts';
import type { LedgerOpeningCoverage } from './ledger-opening-coverage.ts';
import type { LedgerAccountBinding } from './ledger-bindings.ts';
import type {
  StatementLink,
  StatementObservation,
  FixedComparison,
  ObservedOrder,
  ReconciliationScalar,
} from './reconciliation-records.ts';
import type {
  ExecutionNamespace,
  ExecutionObservationPorts,
  ExecutionObservationReport,
} from './execution-observations.ts';
import type { CashEvidence, CashBalanceObservation } from './cash-reconciliation.ts';
export type { ReconciliationScalar } from './reconciliation-records.ts';
export interface LedgerComparisonView {
  revision: number;
  positions: Record<
    string,
    {
      shares: ReconciliationScalar;
      openingNetCents?: number;
      openingCoverage?: LedgerOpeningCoverage;
    }
  >;
  longOptionEvents?: LongOptionReceipt[];
  trades?: LedgerTrade[];
}
export interface ReconciliationBinding {
  symbol: string;
  instrumentId: string;
  currency: string;
}
export interface BrokerComparisonPosition {
  accountId?: string | null;
  instrumentId?: string | null;
  symbol?: string | null;
  currency?: string | null;
  assetClass?: string | null;
  quantity?: ReconciliationScalar;
}
export interface BrokerComparisonExecution {
  executionId?: unknown;
  accountId?: string | null;
  orderRef?: string | null;
  instrumentId?: string | null;
  side?: string | null;
  quantity?: ReconciliationScalar;
  price?: ReconciliationScalar;
  commission?: ReconciliationScalar;
  netAmount?: ReconciliationScalar;
  currency?: string | null;
  asOf?: string | null;
}
export interface ReconciliationSnapshot {
  id: string;
  revision: number;
  immutable: boolean;
  accountId: string;
  data: {
    accountId: string;
    cash?: CashBalanceObservation[] | null;
    positions: BrokerComparisonPosition[];
    executions: BrokerComparisonExecution[] | null;
    orders?: ObservedOrder[] | null;
    coverage?: {
      positionsComplete?: boolean;
      ordersComplete?: boolean;
      executionsComplete?: boolean;
      accountAtomic?: boolean;
    };
  };
  mode?: string;
  source?: string | null;
  asOf?: string | null;
  receivedAt?: string | null;
  missing?: string[];
  inputAuthority?: string;
}
export interface ReconciliationOrder {
  id: string;
  revision: number;
  status: string;
  fields: {
    accountId?: string;
    symbol?: string;
    conid?: ReconciliationScalar;
    currency?: string;
    side?: string;
    quantity?: ReconciliationScalar;
  };
  clientOrderId?: string;
  brokerOrderId?: ReconciliationScalar;
  receipt?: {
    filledQuantity?: ReconciliationScalar;
    remainingQuantity?: ReconciliationScalar;
    orderId?: ReconciliationScalar;
    status?: string | null;
  } | null;
}
export interface ReconciliationReportBody {
  fixed?: FixedComparison;
  evidenceHash?: string;
  executionObservations?: ExecutionObservationReport;
  schemaVersion: 1;
  accountId: string;
  snapshotId: string;
  snapshotRevision: number;
  ledgerRevision: number;
  bindings: ReconciliationBinding[];
  orderVersions: string;
  source: string | null;
  inputAuthority: string;
  receivedAt: string | null;
  createdAt: string;
  status: 'REVIEW_REQUIRED' | 'REVIEWED';
  positions: Record<string, unknown>[];
  executions: Record<string, unknown>[];
  orderFills: Record<string, unknown>[];
  limitations: string[];
  missing: string[];
  summary: { positionDifferences: number; positionUnresolved: number; executionIssues: number };
  review: { note: string; at: string; actor: 'human' } | null;
  ledgerUpdated: false;
  orderSubmissionEnabled: false;
  [metadata: string]: unknown;
}
export interface ReconciliationReport extends ReconciliationReportBody {
  id: string;
  revision: number;
}
export interface CreateReconciliationInput {
  observeCash?: true;
  statementLinks?: { confirmed: true; items: StatementLink[] };
  executionNamespace?: ExecutionNamespace;
  cashEvidence?: CashEvidence[];
  accountId?: string;
  snapshotId: string;
  ledgerRevision: number;
  accountScopeConfirmed: boolean;
  bindings: ReconciliationBinding[];
}
export type ReconciliationErrorFactory = (code: string, message: string, status?: number) => Error;
export interface ReconciliationPorts {
  binding(symbol: string): LedgerAccountBinding | null;
  statements: {
    get(key: string): StatementObservation | null;
    save(value: StatementObservation, revision: number): StatementObservation;
  };
  notifyDifferences(key: string, reportId: string, count: number, createdAt: string): void;
  resolutions: {
    current(key: string): import('./execution-observations.ts').ExecutionResolutionRecord | null;
  };
  observations: ExecutionObservationPorts;
  transaction<T>(work: () => T): T;
  notifyConflict(reportId: string, count: number, createdAt: string): void;
  snapshots: { require(id: string): ReconciliationSnapshot };
  ledger: { read(): LedgerComparisonView };
  orders: { listAccount(accountId: string): ReconciliationOrder[] };
  reports: {
    require(id: string): ReconciliationReport;
    list(limit: number): ReconciliationReport[];
    save(id: string, body: ReconciliationReportBody, revision: number): ReconciliationReport;
  };
  now(): number;
  newId(): string;
  fingerprint(value: unknown): string;
  fail: ReconciliationErrorFactory;
  listLimit: number;
}

const SCALE = 100_000_000n;
export function parseReconciliationDecimal(value: unknown): bigint | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const text = String(value);
  if (!/^-?\d{1,14}(\.\d{1,8})?$/.test(text)) return null;
  const [whole = '0', fraction = ''] = text.replace(/^-/, '').split('.');
  return (
    (text.startsWith('-') ? -1n : 1n) * (BigInt(whole) * SCALE + BigInt(fraction.padEnd(8, '0')))
  );
}
export function formatReconciliationDecimal(value: bigint): string {
  const magnitude = value < 0n ? -value : value;
  const fraction = String(magnitude % SCALE)
    .padStart(8, '0')
    .replace(/0+$/, '');
  return `${value < 0n ? '-' : ''}${magnitude / SCALE}${fraction ? '.' + fraction : ''}`;
}
function normalizedSide(value: unknown): 'BUY' | 'SELL' | null {
  const side = String(value).toUpperCase();
  if (side === 'BUY' || side === 'B') return 'BUY';
  if (side === 'SELL' || side === 'S') return 'SELL';
  return null;
}
function executionIdentity(row: BrokerComparisonExecution): Record<string, unknown> {
  return {
    executionId: row.executionId,
    accountId: row.accountId,
    orderRef: row.orderRef,
    instrumentId: row.instrumentId,
    side: normalizedSide(row.side),
    quantity: row.quantity,
    price: row.price,
    commission: row.commission,
    netAmount: row.netAmount,
    currency: row.currency,
    asOf: row.asOf,
  };
}

export function comparePositions(
  ledger: LedgerComparisonView,
  snapshot: ReconciliationSnapshot,
  bindings: ReconciliationBinding[],
  fail: ReconciliationErrorFactory,
): Record<string, unknown>[] {
  const symbols = new Set<string>();
  const instruments = new Set<string>();
  for (const binding of bindings) {
    if (
      !Object.hasOwn(ledger.positions, binding.symbol) ||
      !/^[1-9]\d{0,14}$/.test(binding.instrumentId) ||
      binding.currency !== 'USD'
    ) {
      throw fail('INVALID_BINDINGS', '映射需要已有账本股票、conid和三位币种。');
    }
    if (symbols.has(binding.symbol) || instruments.has(binding.instrumentId))
      throw fail('INVALID_BINDINGS', '每个股票和合约只能映射一次。');
    symbols.add(binding.symbol);
    instruments.add(binding.instrumentId);
  }
  const positions: Record<string, unknown>[] = bindings.map((binding) => {
    const matches = snapshot.data.positions.filter(
      (row) => row.instrumentId === binding.instrumentId,
    );
    const local = parseReconciliationDecimal(ledger.positions[binding.symbol]?.shares);
    const broker = matches.length === 1 ? matches[0] : null;
    const missingKnown =
      matches.length === 0 &&
      snapshot.data.coverage?.positionsComplete === true &&
      !snapshot.data.positions.some(
        (row) =>
          row.symbol === binding.symbol && ['STK', 'STOCK', ''].includes(row.assetClass ?? ''),
      );
    const comparable =
      local !== null &&
      (missingKnown ||
        (broker &&
          (broker.accountId == null || broker.accountId === snapshot.accountId) &&
          (broker.symbol == null || broker.symbol === binding.symbol) &&
          ['STK', 'STOCK'].includes(broker.assetClass ?? '') &&
          broker.currency === binding.currency));
    const quantity = comparable
      ? missingKnown
        ? 0n
        : parseReconciliationDecimal(broker?.quantity)
      : null;
    return {
      ...binding,
      ledgerQuantity: local === null ? null : formatReconciliationDecimal(local),
      brokerQuantity: quantity === null ? null : formatReconciliationDecimal(quantity),
      difference:
        quantity === null || local === null ? null : formatReconciliationDecimal(quantity - local),
      status: quantity === null ? 'UNRESOLVED' : quantity === local ? 'MATCH' : 'DIFFERENCE',
      reason:
        quantity !== null
          ? missingKnown
            ? 'ABSENT_IN_COMPLETE_POSITION_LIST'
            : 'EXACT_CONTRACT_AND_CURRENCY'
          : matches.length > 1
            ? 'DUPLICATE_CONTRACT'
            : 'MISSING_OR_INCOMPATIBLE_POSITION',
    };
  });
  for (const symbol of Object.keys(ledger.positions).filter((symbol) => !symbols.has(symbol))) {
    positions.push({
      symbol,
      status: 'UNMAPPED_LEDGER',
      reason: 'ACCOUNT_AND_CONTRACT_NOT_CONFIRMED',
    });
  }
  for (const row of snapshot.data.positions.filter(
    (row) =>
      (row.accountId == null || row.accountId === snapshot.accountId) &&
      !instruments.has(row.instrumentId ?? ''),
  )) {
    positions.push({
      instrumentId: row.instrumentId,
      symbol: row.symbol,
      currency: row.currency,
      brokerQuantity: row.quantity,
      status: 'UNMAPPED_BROKER',
      reason: ['STK', 'STOCK'].includes(row.assetClass ?? '')
        ? 'NO_EXPLICIT_LEDGER_BINDING'
        : 'OPTION_OR_OTHER_ASSET_REQUIRES_MANUAL_REVIEW',
    });
  }
  return positions;
}

export function compareExecutions(
  snapshot: ReconciliationSnapshot,
  orders: ReconciliationOrder[],
  conflictingIds: ReadonlySet<string> = new Set(),
): {
  executions: Record<string, unknown>[];
  orderFills: Record<string, unknown>[];
} {
  const references = new Map<string | undefined, ReconciliationOrder[]>();
  const groups = new Map<string, BrokerComparisonExecution[]>();
  const executions: Record<string, unknown>[] = [];
  const submitted = orders.filter(
    (row) =>
      (!row.fields.accountId || row.fields.accountId === snapshot.accountId) &&
      !['READY', 'NEEDS_INPUT', 'PREVIEWED', 'DISCARDED', 'DRAFT'].includes(row.status),
  );
  for (const order of submitted) {
    if (!order.clientOrderId || order.clientOrderId.trim() !== order.clientOrderId) continue;
    const group = references.get(order.clientOrderId) ?? [];
    group.push(order);
    references.set(order.clientOrderId, group);
  }
  for (const row of snapshot.data.executions ?? []) {
    if (
      typeof row.executionId !== 'string' ||
      !row.executionId ||
      row.executionId.trim() !== row.executionId ||
      row.executionId.length > 160
    ) {
      executions.push({ ...executionIdentity(row), status: 'INVALID_EXECUTION_ID' });
      continue;
    }
    const group = groups.get(row.executionId) ?? [];
    group.push(row);
    groups.set(row.executionId, group);
  }
  const sums = new Map<
    string,
    { quantity: bigint; commission: bigint; commissionComplete: boolean; count: number }
  >();
  for (const [executionId, rows] of groups) {
    const row = rows[0];
    if (!row) continue;
    // The identity fields are constructed in a fixed order. This compares exact input facts
    // without requiring a crypto library or depending on irrelevant provider metadata.
    if (new Set(rows.map((item) => JSON.stringify(executionIdentity(item)))).size > 1) {
      executions.push({ executionId, status: 'CONFLICTING_DUPLICATES', occurrences: rows.length });
      continue;
    }
    const candidates = typeof row.orderRef === 'string' ? (references.get(row.orderRef) ?? []) : [];
    const order = candidates.length === 1 ? candidates[0] : null;
    const quantity = parseReconciliationDecimal(row.quantity);
    const price = parseReconciliationDecimal(row.price);
    let status: string;
    if (conflictingIds.has(executionId)) status = 'CROSS_SNAPSHOT_CONFLICT';
    else if (row.accountId !== snapshot.data.accountId) status = 'ACCOUNT_MISMATCH';
    else if (!order) status = candidates.length > 1 ? 'AMBIGUOUS_ORDER_REF' : 'UNLINKED_ORDER_REF';
    else if (
      String(order.fields.conid) !== row.instrumentId ||
      order.fields.side !== normalizedSide(row.side) ||
      order.fields.currency !== row.currency
    )
      status = 'IDENTITY_MISMATCH';
    else if (quantity === null || quantity <= 0n || price === null || price < 0n)
      status = 'INVALID_EXECUTION_AMOUNT';
    else status = 'LINKED';
    executions.push({
      ...executionIdentity(row),
      status,
      occurrences: rows.length,
      ...(status === 'LINKED' && order ? { intentId: order.id } : {}),
    });
    if (status === 'LINKED' && order && quantity !== null) {
      const sum = sums.get(order.id) ?? {
        quantity: 0n,
        commission: 0n,
        commissionComplete: true,
        count: 0,
      };
      sum.quantity += quantity;
      sum.count++;
      const commission = parseReconciliationDecimal(row.commission);
      if (commission === null) sum.commissionComplete = false;
      else sum.commission += commission;
      sums.set(order.id, sum);
    }
  }
  const orderFills = submitted.map((row) => {
    const sum = sums.get(row.id);
    const reported = parseReconciliationDecimal(row.receipt?.filledQuantity);
    const visible = sum?.quantity ?? 0n;
    const requested = parseReconciliationDecimal(row.fields.quantity);
    return {
      intentId: row.id,
      clientOrderId: row.clientOrderId,
      brokerOrderId: row.brokerOrderId ?? null,
      symbol: row.fields.symbol,
      currency: row.fields.currency,
      visibleQuantity: formatReconciliationDecimal(visible),
      reportedFilledQuantity: reported === null ? null : formatReconciliationDecimal(reported),
      knownCommission: sum ? formatReconciliationDecimal(sum.commission) : null,
      commissionComplete: sum?.commissionComplete ?? false,
      executionCount: sum?.count ?? 0,
      status:
        snapshot.data.executions === null
          ? 'EXECUTIONS_UNAVAILABLE'
          : requested !== null && visible > requested
            ? 'OVERFILLED'
            : reported === null
              ? 'REPORTED_FILL_UNKNOWN'
              : visible === reported
                ? 'VISIBLE_QUANTITY_MATCH'
                : visible > reported
                  ? 'VISIBLE_EXCEEDS_RECEIPT'
                  : 'VISIBLE_WINDOW_GAP',
      reason:
        snapshot.data.executions === null
          ? 'EXECUTIONS_UNAVAILABLE'
          : snapshot.data.coverage?.executionsComplete === true
            ? 'DECLARED_EXECUTION_WINDOW'
            : 'VISIBLE_EXECUTIONS_ARE_NOT_COMPLETE_HISTORY',
    };
  });
  return { executions, orderFills };
}
