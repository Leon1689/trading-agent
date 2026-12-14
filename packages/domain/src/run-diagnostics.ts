/** Correlation metadata carries no authorization and never includes request bodies or credentials. */
export interface RequestCorrelation {
  traceId?: string;
  taskId?: string;
}

export interface RunDiagnostics {
  traceId: string;
  taskId: string;
  startedAt: string;
  trigger: 'MANUAL' | 'SCHEDULED';
  accounts: Array<{
    accountId: string;
    environment: 'UNKNOWN' | 'SYNTHETIC' | 'LOCAL_SIM' | 'PAPER' | 'LIVE';
    evidence: 'REQUEST_ONLY' | 'SNAPSHOT_METADATA';
  }>;
}

export function createRunDiagnostics(input: {
  taskId: string;
  traceId?: string;
  now: number;
  manual: boolean;
  accountId?: string | null;
}): RunDiagnostics {
  return {
    traceId: input.traceId ?? input.taskId,
    taskId: input.taskId,
    startedAt: new Date(input.now).toISOString(),
    trigger: input.manual ? 'MANUAL' : 'SCHEDULED',
    accounts: input.accountId
      ? [{ accountId: input.accountId, environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' }]
      : [],
  };
}

export function withSnapshotDiagnostics(
  diagnostics: RunDiagnostics,
  snapshot: { accountId: string; mode?: string; environment?: unknown },
): RunDiagnostics {
  return {
    ...diagnostics,
    accounts: [
      {
        accountId: snapshot.accountId,
        environment:
          snapshot.mode === 'synthetic'
            ? 'SYNTHETIC'
            : snapshot.environment === 'PAPER' ||
                snapshot.environment === 'LIVE' ||
                snapshot.environment === 'LOCAL_SIM'
              ? snapshot.environment
              : 'UNKNOWN',
        evidence: 'SNAPSHOT_METADATA',
      },
    ],
  };
}
