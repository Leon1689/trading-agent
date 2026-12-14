import type { CashEvidence, CashMovement } from '../../domain/src/cash-reconciliation.ts';
import type {
  CreateReconciliationInput,
  ReconciliationSnapshot,
  ReconciliationPorts,
} from '../../domain/src/reconciliation.ts';
import type {
  StatementIdentity,
  StatementObservationItem,
} from '../../domain/src/reconciliation-records.ts';
import { statementFacts, statementKey } from '../../domain/src/statement-identity.ts';

type Ports = Pick<ReconciliationPorts, 'fingerprint' | 'statements' | 'fail' | 'resolutions'>;
type Result = {
  evidence: CashEvidence[];
  items: StatementObservationItem[];
  newConflicts: number;
  selections: number;
};
/** Runs inside the report transaction. Only a separately agreed stable namespace may accumulate cash evidence. */
export function observeStatements(
  ports: Ports,
  input: CreateReconciliationInput,
  snapshot: ReconciliationSnapshot,
  reportId: string,
): Result {
  const evidence = input.cashEvidence ?? [];
  const result: Result = { evidence, items: [], newConflicts: 0, selections: 0 };
  if (!input.observeCash) return result;
  const namespace = input.executionNamespace;
  const { accountId, source, mode, inputAuthority } = snapshot;
  if (
    !namespace ||
    !source ||
    !mode ||
    !inputAuthority ||
    (mode === 'synthetic') !== (namespace.environment === 'LOCAL_SIM') ||
    !evidence.some((e) => e.events.length)
  ) {
    throw ports.fail(
      'STATEMENT_SCOPE_REQUIRED',
      '跨快照现金登记需要确认来源、环境和非空现金流水。',
    );
  }
  if (evidence.reduce((n, e) => n + e.events.length, 0) > 2000)
    throw ports.fail('STATEMENT_LIMIT', '每次登记最多 2000 条现金流水。');
  result.evidence = evidence.map((row) => {
    const groups = new Map<string, CashMovement[]>();
    for (const event of row.events) {
      if (event.accountId !== accountId || event.currency !== row.currency)
        throw ports.fail('STATEMENT_SCOPE_MISMATCH', '流水与本次登记的账户或币种不一致。', 409);
      const group = groups.get(event.eventId);
      if (group) group.push(event);
      else groups.set(event.eventId, [event]);
    }
    const events: CashMovement[] = [];
    for (const [eventId, submitted] of groups) {
      const identity: StatementIdentity = {
        ...namespace,
        kind: 'CASH_MOVEMENT',
        authority: 'USER_DECLARED',
        accountId,
        source,
        sourceMode: mode,
        inputAuthority,
        currency: row.currency,
        eventId,
      };
      const key = ports.fingerprint(statementKey(identity));
      let stored = ports.statements.get(key);
      let conflict = false;
      for (const facts of submitted) {
        const fingerprint = ports.fingerprint(statementFacts(facts));
        if (stored?.variants.some((v) => v.fingerprint === fingerprint)) continue;
        const revision = stored?.revision ?? 0;
        if (revision >= 100)
          throw ports.fail(
            'STATEMENT_LIMIT',
            '同一现金事件最多保留 100 个不同版本，本次登记已回滚。',
          );
        conflict ||= revision > 0;
        const variant = {
          fingerprint,
          facts,
          firstReportId: reportId,
          snapshotId: snapshot.id,
          snapshotRevision: snapshot.revision,
        };
        stored = ports.statements.save(
          {
            key,
            identity,
            revision: revision + 1,
            variants: [...(stored?.variants ?? []), variant],
          },
          revision,
        );
      }
      if (!stored) throw ports.fail('STATEMENT_INVALID', '现金登记缺少原始流水。', 409);
      if (conflict) result.newConflicts++;
      const decision = ports.resolutions.current(key);
      const chosen =
        decision?.action === 'SELECT' && decision.observationRevision === stored.revision
          ? stored.variants.find((v) => v.fingerprint === decision.selectedFingerprint)
          : null;
      result.items.push({ ...stored, submitted, ...(decision ? { resolution: decision } : {}) });
      if (chosen) {
        events.push(chosen.facts);
        result.selections++;
      } else if (stored.variants.length > 1) events.push(...stored.variants.map((v) => v.facts));
      else events.push(...submitted);
      if (events.length > 2000)
        throw ports.fail('STATEMENT_LIMIT', '包含历史冲突版本后流水超过 2000 条，请分批核对。');
    }
    return { ...row, events };
  });
  return result;
}
