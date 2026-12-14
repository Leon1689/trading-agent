import {
  HttpRequestDiagnosticsSchema,
  HttpResponseDiagnosticsSchema,
} from '../../contracts/src/http-diagnostics.ts';
import type {
  HttpRequestDiagnostics,
  HttpResponseDiagnostics,
} from '../../contracts/src/http-diagnostics.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

export interface HttpAuditStore {
  append(event: object): void;
  withRequestDiagnostics<T>(info: HttpRequestDiagnostics, action: () => Promise<T>): Promise<T>;
}
export interface HttpRequestAudit {
  run(info: HttpRequestDiagnostics, action: () => Promise<void>): Promise<void>;
  complete(info: HttpRequestDiagnostics, result: HttpResponseDiagnostics): boolean;
}

/** A terminal audit failure never rewrites a possibly committed business response. */
export function createHttpRequestAudit(store: HttpAuditStore): HttpRequestAudit {
  return {
    async run(info, action): Promise<void> {
      const parsed = HttpRequestDiagnosticsSchema.parse(info);
      return store.withRequestDiagnostics(parsed, async () => {
        try {
          store.append({ operation: 'http.request', phase: 'STARTED', ...parsed });
        } catch {
          throw new TradingError('AUDIT_UNAVAILABLE', 'Request auditing is unavailable.', 503);
        }
        await action();
      });
    },
    complete(info, result): boolean {
      const parsed = HttpRequestDiagnosticsSchema.parse(info);
      const response = HttpResponseDiagnosticsSchema.parse(result);
      try {
        store.append({
          operation: 'http.request',
          phase: 'RESPONSE_READY',
          ...parsed,
          ...response,
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}
