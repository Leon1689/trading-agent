import { matchedRoutes } from 'hono/route';
import type { MiddlewareHandler } from 'hono';
import { HttpRequestDiagnosticsSchema } from '../../../packages/contracts/src/http-diagnostics.ts';
import type { ApiEnv } from './http.ts';
import type { TradingApiPorts } from './ports.ts';

/** Authenticated requests only. Never inspect the request body, query values, or headers. */
export function requestDiagnostics(
  audit: TradingApiPorts['requestAudit'],
  now: () => number,
): MiddlewareHandler<ApiEnv> {
  return async (context, next): Promise<void> => {
    if (!audit || !context.req.path.startsWith('/api/')) {
      await next();
      return;
    }
    const selection = context.get('session').accountSelection.read();
    const route = matchedRoutes(context).findLast(
      (entry) => entry.method !== 'ALL' && entry.path.startsWith('/api/'),
    );
    const method = context.req.method;
    const info = HttpRequestDiagnosticsSchema.parse({
      diagnostics: {
        traceId: context.get('traceId'),
        taskId: context.get('requestTaskId'),
        startedAt: new Date(now()).toISOString(),
        trigger: 'MANUAL',
        accounts: selection.accountId
          ? [{ accountId: selection.accountId, environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' }]
          : [],
      },
      method: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(method)
        ? method
        : 'OTHER',
      route: route?.path ?? 'UNMATCHED',
      accountScope: selection.accountId ? 'SESSION_SELECTION' : 'NONE',
    });
    await audit.run(info, async () => {
      await next();
      const recorded = audit.complete(info, { status: context.res.status });
      context.header('x-trading-audit-status', recorded ? 'recorded' : 'incomplete');
    });
  };
}
