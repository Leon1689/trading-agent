import type { TaskDiagnostics } from '../../../contracts/src/task-diagnostics.ts';
import type { TaskAccountSnapshot } from '../../../domain/src/trading-task-ports.ts';

/** Request references are not account authentication or environment evidence. */
export function requestedDiagnosticAccounts(
  input: unknown,
  scopes: readonly string[],
): NonNullable<TaskDiagnostics['accounts']> {
  if (!scopes.some((scope) => scope === 'broker' || scope === 'trade')) return [];
  return requestedTaskAccounts(input).map((id) => ({
    accountId: id,
    environment: 'UNKNOWN',
    evidence: 'REQUEST_ONLY',
  }));
}
/** Account references in a task request cannot expand a selected account. */
export function requestedTaskAccounts(input: unknown): string[] {
  if (typeof input !== 'object' || input === null) return [];
  const accountId: unknown = Reflect.get(input, 'accountId');
  const accountIds: unknown = Reflect.get(input, 'accountIds');
  const fields: unknown = Reflect.get(input, 'fields');
  const orderAccount: unknown =
    typeof fields === 'object' && fields !== null ? Reflect.get(fields, 'accountId') : undefined;
  const candidates: unknown[] = [
    accountId,
    ...(Array.isArray(accountIds) ? accountIds : []),
    orderAccount,
  ];
  const unique = [
    ...new Set(
      candidates.filter(
        (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 160,
      ),
    ),
  ];
  return unique;
}

export function recordSnapshotDiagnostic(
  diagnostics: TaskDiagnostics,
  snapshot: TaskAccountSnapshot,
): void {
  const environment =
    snapshot.mode === 'synthetic'
      ? 'SYNTHETIC'
      : snapshot.environment === 'PAPER' ||
          snapshot.environment === 'LIVE' ||
          snapshot.environment === 'LOCAL_SIM'
        ? snapshot.environment
        : 'UNKNOWN';
  const row = {
    accountId: snapshot.accountId,
    environment,
    evidence: 'SNAPSHOT_METADATA',
  } as const;
  diagnostics.accounts = [
    ...(diagnostics.accounts ?? []).filter((item) => item.accountId !== snapshot.accountId),
    row,
  ];
}
