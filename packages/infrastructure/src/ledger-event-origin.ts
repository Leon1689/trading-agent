import { LedgerEventOriginSchema } from '../../contracts/src/ledger-event-origin.ts';
import type { LedgerEventOrigin } from '../../contracts/src/ledger-event-origin.ts';
import type { HttpRequestDiagnostics } from '../../contracts/src/http-diagnostics.ts';
import type { RequestCorrelation } from '../../domain/src/run-diagnostics.ts';

export interface LedgerOriginSource {
  requestDiagnostics(): HttpRequestDiagnostics | null;
  operationCorrelation(): RequestCorrelation | null;
}

/** Read once inside the source transaction. Replay must never consult a current request. */
export function readLedgerEventOrigin(
  source: LedgerOriginSource | undefined,
): LedgerEventOrigin | null {
  const request = source?.requestDiagnostics();
  const operation = source?.operationCorrelation();
  const correlation = operation?.traceId || operation?.taskId ? operation : request?.diagnostics;
  if (!correlation) return null;
  return LedgerEventOriginSchema.parse({
    correlation: { traceId: correlation.traceId, taskId: correlation.taskId },
    ...(request
      ? { request: { traceId: request.diagnostics.traceId, taskId: request.diagnostics.taskId } }
      : {}),
    accounts: request?.diagnostics.accounts ?? [],
    accountScope: request?.accountScope ?? 'NONE',
  });
}
