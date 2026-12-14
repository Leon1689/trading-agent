import type {
  ReconciliationBinding,
  ReconciliationOrder,
  ReconciliationPorts,
  LedgerComparisonView,
  ReconciliationSnapshot,
  ReconciliationReportBody,
} from '../../domain/src/reconciliation.ts';
import type { FixedComparison } from '../../domain/src/reconciliation-records.ts';

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entries.map(([key, v]) => [key, canonical(v)]));
  }
  return value;
}
type Ports = Pick<ReconciliationPorts, 'binding' | 'fingerprint' | 'fail'>;
export function pins(
  ports: Ports,
  snapshot: ReconciliationSnapshot,
  ledger: LedgerComparisonView,
  orders: ReconciliationOrder[],
  bindings: ReconciliationBinding[],
): Pick<FixedComparison, 'ordersHash' | 'bindingsHash' | 'ledgerHash' | 'snapshotHash'> {
  const states = bindings.map(({ symbol, currency }) => {
    const b = ports.binding(symbol);
    if (b?.status === 'BOUND' && (b.accountId !== snapshot.accountId || b.currency !== currency))
      throw ports.fail('ACCOUNT_MISMATCH', '账本当前的账户或币种绑定与固定快照不符。', 409);
    return [symbol, b];
  });
  const hash = (value: unknown): string => ports.fingerprint(canonical(value));
  return {
    snapshotHash: hash(snapshot),
    ledgerHash: hash(ledger),
    ordersHash: hash(orders),
    bindingsHash: hash(states),
  };
}
/** Hash only report facts and human review. Ignore store timestamps, UI annotations and computed freshness. */
export function evidenceHash(ports: Ports, id: string, r: ReconciliationReportBody): string {
  return ports.fingerprint(
    canonical([
      id,
      r.schemaVersion,
      r.accountId,
      r.snapshotId,
      r.snapshotRevision,
      r.ledgerRevision,
      r.bindings,
      r.orderVersions,
      r.source,
      r.inputAuthority,
      r.asOf,
      r.receivedAt,
      r.createdAt,
      r.status,
      r.review,
      r.positions,
      r.executionObservations,
      r.executionConflictCount,
      r.cash,
      r.executions,
      r.orderFills,
      r.limitations,
      r.missing,
      r.summary,
      r.fixed,
      r.ledgerUpdated,
      r.orderSubmissionEnabled,
    ]),
  );
}
