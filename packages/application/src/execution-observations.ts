import {
  appendExecutionObservation,
  executionFacts,
  executionIdentity,
} from '../../domain/src/execution-observations.ts';
import type {
  ExecutionNamespace,
  ExecutionObservationItem,
  ExecutionObservationPorts,
  ExecutionObservationReport,
} from '../../domain/src/execution-observations.ts';
import type { ReconciliationSnapshot } from '../../domain/src/reconciliation.ts';

/** Called inside the report transaction; has no order or ledger write capability. */
export function observeExecutions(
  ports: ExecutionObservationPorts,
  snapshot: ReconciliationSnapshot,
  namespace: ExecutionNamespace,
  reportId: string,
): { report: ExecutionObservationReport; newConflicts: number } {
  const rows = snapshot.data.executions ?? [];
  if (rows.length > 1000)
    throw ports.fail(
      'EXECUTION_OBSERVATION_LIMIT',
      '跨快照登记单次最多1000行；请使用明确分批的固定快照。',
    );
  const items = new Map<string, ExecutionObservationItem>();
  const newKeys = new Set<string>();
  const conflictKeys = new Set<string>();
  const unresolved: ExecutionObservationReport['unresolved'] = [];
  for (const [rowIndex, row] of rows.entries()) {
    const facts = executionFacts(row);
    const identity = executionIdentity(namespace, snapshot, facts);
    if (typeof identity === 'string') {
      unresolved.push({ rowIndex, reason: identity, facts });
      continue;
    }
    const key = ports.fingerprint(identity);
    const previous = ports.get(key);
    if (previous && ports.fingerprint(previous.identity) !== key)
      throw ports.fail(
        'EXECUTION_OBSERVATION_CORRUPT',
        '成交身份记录不一致，请保留数据并核对。',
        409,
      );
    if (!previous) newKeys.add(key);
    const next = appendExecutionObservation(previous, {
      key,
      identity,
      facts,
      fingerprint: ports.fingerprint(facts),
      reference: {
        snapshotId: snapshot.id,
        snapshotRevision: snapshot.revision,
        rowIndex,
        firstReportId: reportId,
      },
    });
    if (
      next.value.variants.length > 100 ||
      next.value.variants.reduce((n, variant) => n + variant.references.length, 0) > 1000
    )
      throw ports.fail(
        'EXECUTION_OBSERVATION_LIMIT',
        '该成交的版本或来源引用超限；请保留证据并分离核查。',
      );
    const saved = next.changed ? ports.save(next.value, previous?.revision ?? 0) : next.value;
    if (next.newConflict) conflictKeys.add(key);
    items.set(key, {
      ...saved,
      status: saved.variants.length > 1 ? 'CONFLICT' : newKeys.has(key) ? 'NEW' : 'REPEAT',
    });
  }
  // Bound full history included in a fixed report. Never truncate unresolved evidence silently.
  if (
    [...items.values()].reduce(
      (n, entry) => n + entry.variants.reduce((v, variant) => v + variant.references.length, 0),
      0,
    ) > 2000
  )
    throw ports.fail(
      'EXECUTION_OBSERVATION_LIMIT',
      '本次报告历史引用超限，请分批核对；本次登记全部回滚。',
    );
  return {
    newConflicts: conflictKeys.size,
    report: {
      namespace,
      authority: 'USER_DECLARED',
      items: [...items.values()],
      unresolved,
      summary: {
        uniqueKeys: items.size,
        conflicts: [...items.values()].filter((item) => item.status === 'CONFLICT').length,
        unresolved: unresolved.length,
      },
      posted: false,
    },
  };
}
