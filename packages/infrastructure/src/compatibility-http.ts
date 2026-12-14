import { HTTP_REQUEST_TIMEOUT_MS } from '../../contracts/src/server-runtime.ts';
import { decodeWireJson } from '../../contracts/src/wire-json.ts';
import type { HttpRequestAudit } from './http-request-audit.ts';
import { HttpRequestDiagnosticsSchema } from '../../contracts/src/http-diagnostics.ts';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { TradingError } from '../../domain/src/trading-error.ts';
import { parseProviderJson } from '../../contracts/src/read-transport.ts';
import {
  trackHostOperation,
  createCompatibilityLifetime,
  attachCompatibilityHost,
} from '../../application/src/compatibility-lifetime.ts';
import type { ActiveHostOperations } from '../../application/src/compatibility-lifetime.ts';

const CommandSchema = z.strictObject({
  operation: z.string().min(1).max(160),
  args: z.record(z.string(), z.unknown()).nullable().optional(),
});
export interface CompatibilityHttpPorts {
  readonly requestAudit?: HttpRequestAudit;
  requestBytes: number;
  bootstrap(): Record<string, unknown>;
  locales: unknown;
  execute(
    operation: string,
    args: Record<string, unknown>,
    context: { actor: 'human'; signal: AbortSignal; traceId: string },
  ): Promise<unknown>;
  failure(error: unknown): unknown;
}
function assertConnected(request: Request): void {
  if (request.signal.aborted) throw new TradingError('CANCELLED', '请求已取消。', 499);
}
async function readCommand(
  request: Request,
  limit: number,
): Promise<z.infer<typeof CommandSchema>> {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))
    throw new TradingError('BODY_TOO_LARGE', '请求超过大小限制。', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new TradingError('INVALID_JSON', '请求JSON无效。');
  // One deadline covers the whole upload, even if a peer keeps sending empty chunks.
  const expiresAt = performance.now() + HTTP_REQUEST_TIMEOUT_MS;
  let expired = false;
  const cancel = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  const deadline = setTimeout(() => {
    if (!request.signal.aborted) {
      expired = true;
      cancel();
    }
  }, HTTP_REQUEST_TIMEOUT_MS);
  const ensureReading = (): void => {
    if (!expired) assertConnected(request);
    if (expired || performance.now() >= expiresAt)
      throw new TradingError('REQUEST_TIMEOUT', '请求体读取超时。', 408);
  };
  request.signal.addEventListener('abort', cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      ensureReading();
      const result = await reader.read();
      ensureReading();
      if (result.done) break;
      bytes += result.value.byteLength;
      if (bytes > limit) throw new TradingError('BODY_TOO_LARGE', '请求超过大小限制。', 413);
      if (result.value.byteLength > 0) chunks.push(result.value);
    }
  } catch (error) {
    cancel();
    throw error;
  } finally {
    clearTimeout(deadline);
    request.signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
  let value: unknown;
  try {
    value = decodeWireJson(Buffer.concat(chunks));
  } catch (error) {
    if (error instanceof RangeError)
      throw new TradingError('INVALID_REQUEST', '请求中包含非有限数值。');
    throw new TradingError('INVALID_JSON', '请求JSON无效。');
  }
  const command = CommandSchema.safeParse(value);
  if (!command.success || parseProviderJson(value) === null)
    throw new TradingError('INVALID_REQUEST', '请求只允许operation和args，且必须是有效JSON数据。');
  return command.data;
}
function errorStatus(error: unknown): number {
  if (error instanceof TradingError) return error.status;
  if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) return 499;
  if (
    error &&
    typeof error === 'object' &&
    'status' in error &&
    typeof error.status === 'number' &&
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status <= 599
  )
    return error.status;
  return 500;
}
// Node's Request may follow its caller through a weak reference. Keep the
// per-dispatch signal reachable until the entire operation settles. Do not
// retain Request, headers, tokens or bodies here, or coalesce concurrent calls.
const pendingSignals = new Set<{ readonly signal: AbortSignal }>();

/** This adapter requires the legacy connection's authentication and Host/Origin enforcement. It is not mounted by Hono. */
export function createCompatibilityHttpHandler(
  ports: CompatibilityHttpPorts,
): (request: Request) => Promise<Response> {
  if (!Number.isSafeInteger(ports.requestBytes) || ports.requestBytes < 1)
    throw new TradingError('INVALID_CONFIG', '请求大小限制无效。', 500);
  return async (request) => {
    const traceId = randomUUID();
    const requestId = randomUUID();
    const info = HttpRequestDiagnosticsSchema.parse({
      diagnostics: {
        traceId,
        taskId: requestId,
        startedAt: new Date().toISOString(),
        trigger: 'MANUAL',
        accounts: [],
      },
      method: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(request.method)
        ? request.method
        : 'OTHER',
      route: '/api/trading-workbench',
      accountScope: 'NONE',
    });
    const failed = (error: unknown): Response =>
      Response.json(
        { ok: false, error: ports.failure(error), traceId },
        { status: errorStatus(error), headers: { 'cache-control': 'no-store' } },
      );
    const dispatch = async (): Promise<Response> => {
      try {
        assertConnected(request);
        // Only the historical host's opaque token is tolerated. Never authenticate from it or forward it to an operation.
        const params = new URL(request.url).searchParams;
        if (params.size > 1 || (params.size === 1 && !params.has('token')))
          throw new TradingError('INVALID_REQUEST', '兼容操作不接受业务查询参数。');
        let data: unknown;
        if (request.method === 'GET') data = { ...ports.bootstrap(), locales: ports.locales };
        else {
          if (request.method !== 'POST')
            throw new TradingError('METHOD_NOT_ALLOWED', 'HTTP方法不受支持。', 405);
          const command = await readCommand(request, ports.requestBytes);
          assertConnected(request);
          data = await ports.execute(command.operation, command.args ?? {}, {
            actor: 'human',
            signal: request.signal,
            traceId,
          });
        }
        return Response.json(
          { ok: true, data, traceId },
          { headers: { 'cache-control': 'no-store' } },
        );
      } catch (error) {
        return failed(error);
      }
    };
    let response: Response | undefined;
    const pending = { signal: request.signal };
    pendingSignals.add(pending);
    try {
      const work = async (): Promise<void> => {
        response = await dispatch();
        if (ports.requestAudit)
          response.headers.set(
            'x-trading-audit-status',
            ports.requestAudit.complete(info, { status: response.status })
              ? 'recorded'
              : 'incomplete',
          );
      };
      if (ports.requestAudit) await ports.requestAudit.run(info, work);
      else await work();
      if (!response) throw new TradingError('OPERATION_FAILED', '请求未返回结果。', 500);
    } catch (error) {
      response = failed(error);
    } finally {
      pendingSignals.delete(pending);
    }
    response.headers.set('x-trading-trace-id', traceId);
    response.headers.set('x-trading-request-id', requestId);
    return response;
  };
}
export function trackCompatibilityRequest(
  state: ActiveHostOperations,
  handler: (request: Request) => Promise<Response>,
  request: Request,
): Promise<Response> {
  return trackHostOperation(state, () =>
    handler(
      new Request(request, {
        signal: AbortSignal.any([request.signal, state.shutdown.signal]),
      }),
    ),
  );
}

export interface CompatibilityHttpHost {
  effect(setup: () => unknown, description: string): unknown;
  connection: {
    fetch: {
      register(route: {
        path: '/api/trading-workbench';
        methods: ['GET', 'POST'];
        requestBody: 'buffered';
        fetch(request: Request): Promise<Response>;
      }): unknown;
    };
  };
}
export async function mountCompatibilityHttp(
  host: CompatibilityHttpHost,
  ports: CompatibilityHttpPorts & {
    scheduler: { enabled: boolean; pollMs: number };
    tick(signal: AbortSignal): Promise<unknown>;
    report(error: unknown): void;
    closeService(): void | Promise<void>;
    closeLedger(): void | Promise<void>;
  },
): Promise<void> {
  const lifetime = createCompatibilityLifetime(ports);
  await attachCompatibilityHost(lifetime, () => {
    const handler = createCompatibilityHttpHandler(ports);
    host.effect(() => lifetime.stop, 'trading-workbench: stop scheduling');
    host.effect(
      () =>
        host.connection.fetch.register({
          path: '/api/trading-workbench',
          methods: ['GET', 'POST'],
          requestBody: 'buffered',
          fetch: (request) => trackCompatibilityRequest(lifetime.state, handler, request),
        }),
      'trading-workbench: authenticated HTTP API',
    );
    if (ports.scheduler.enabled)
      lifetime.schedule(ports.tick, ports.scheduler.pollMs, ports.report);
    host.effect(() => lifetime.close, 'trading-workbench: settle operations and close storage');
  });
}
