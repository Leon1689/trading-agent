import {
  SessionViewSchema,
  LogoutViewSchema,
} from '../../../../packages/contracts/src/workbench-views.ts';
import { decodeWireJson, requireFiniteJson } from '../../../../packages/contracts/src/wire-json.ts';
import { z } from 'zod';
import { readEventStream } from './sse.ts';
import type { ChatStreamEvent } from '../../../../packages/contracts/src/chat-stream.ts';
import {
  validRequestTarget,
  scopeParameter,
} from '../../../../packages/contracts/src/http-parameters.ts';
import { ChatStreamQuerySchema } from '../../../../packages/contracts/src/chat-stream.ts';
import { ApiErrorSchema, ResourceIdSchema } from '../../../../packages/contracts/src/api.ts';

const sessionSchema = SessionViewSchema;
export const apiReadTimeoutMs = 30000;
export class RequestFailure extends Error {
  readonly code: string;
  readonly traceId: string;
  constructor(code: string, message: string, traceId = '') {
    super(message);
    this.name = 'RequestFailure';
    this.code = code;
    this.traceId = traceId;
  }
}

/** Only locally measured read deadlines use this type; server error codes remain source text. */
export class ReadTimeoutFailure extends RequestFailure {
  constructor() {
    super('READ_TIMEOUT', '读取超过30秒，已停止等待。请检查连接后重新读取当前状态。');
  }
}

export const apiWriteTimeoutMs = 120000;
export class WriteTimeoutFailure extends RequestFailure {
  constructor() {
    super(
      'WRITE_OUTCOME_UNKNOWN',
      '写入等待超过两分钟，结果未知。请先重新读取当前状态，核对后再操作。',
    );
  }
}

/** Bound the wait even when transport or body consumption ignores cancellation. Only complete SSE frames renew the idle deadline. */
async function boundedRequest<T>(
  kind: 'read' | 'write',
  external: AbortSignal | undefined,
  run: (signal: AbortSignal, renew: () => void) => Promise<T>,
): Promise<T> {
  external?.throwIfAborted();
  const controller = new AbortController();
  const signal = controller.signal;
  const cancel = (): void => controller.abort(external?.reason);
  external?.addEventListener('abort', cancel, { once: true });
  let onAbort = (): void => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const renew = (): void => {
    if (signal.aborted) return;
    clearTimeout(timer);
    timer = setTimeout(
      () =>
        controller.abort(kind === 'write' ? new WriteTimeoutFailure() : new ReadTimeoutFailure()),
      kind === 'write' ? apiWriteTimeoutMs : apiReadTimeoutMs,
    );
  };
  renew();
  try {
    return await Promise.race([run(signal, renew), aborted]);
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', cancel);
    signal.removeEventListener('abort', onAbort);
  }
}

async function readBody(response: Response, signal: AbortSignal): Promise<unknown> {
  try {
    const bytes = await response.arrayBuffer();
    signal.throwIfAborted();
    return decodeWireJson(new Uint8Array(bytes));
  } catch {
    signal.throwIfAborted();
    throw new RequestFailure('INVALID_RESPONSE', '服务未返回有效数据，请刷新当前状态。');
  }
}

const connectionMessages = {
  STREAM_INTERRUPTED: '对话读取中断。点击“继续读取已有事件”可从上次位置恢复，无需再次发送问题。',
  WRITE_INTERRUPTED: '写入连接中断，结果未知。请先核对当前记录，避免重复操作。',
  READ_INTERRUPTED: '连接中断。请检查连接后重新读取。',
} as const;
export class ConnectionFailure extends RequestFailure {
  readonly messageKey: (typeof connectionMessages)[keyof typeof connectionMessages];
  constructor(code: keyof typeof connectionMessages) {
    super(code, connectionMessages[code]);
    this.messageKey = connectionMessages[code];
  }
}

/** Browser capability tokens live only in this instance, never in storage or chat. */
export class ApiClient {
  private csrf: string | null = null;
  private generation = 0;
  private readonly transport: typeof fetch;
  constructor(transport: typeof fetch = (...args) => globalThis.fetch(...args)) {
    this.transport = transport;
  }

  private stopObserving: (() => void) | null = null;
  private expiresAt: string | null = null;
  private onSessionEnd: ((reason: 'expired' | 'logout' | 'peer') => void) | null = null;

  private invalidate(generation: number, reason: 'expired' | 'logout' | 'peer'): void {
    if (generation !== this.generation || this.csrf === null) return;
    this.generation++;
    this.csrf = null;
    this.expiresAt = null;
    const notify = this.onSessionEnd;
    this.onSessionEnd = null;
    notify?.(reason);
  }

  /** One workbench per client. Peer notices contain no identifiers, credentials or account data. */
  observeSession(onEnd: (reason: 'expired' | 'logout' | 'peer') => void): () => void {
    this.stopObserving?.();
    const generation = this.generation;
    const expiresAt = this.expiresAt;
    if (!expiresAt || !this.csrf) {
      onEnd('expired');
      return () => {};
    }
    const remaining = Date.parse(expiresAt) - Date.now();
    if (!(remaining > 0)) {
      this.invalidate(generation, 'expired');
      onEnd('expired');
      return () => {};
    }
    let peer: BroadcastChannel | undefined;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        peer = new BroadcastChannel('trading-agent-session');
        peer.onmessage = (event: MessageEvent<unknown>) => {
          const message = event.data;
          if (
            message &&
            typeof message === 'object' &&
            'type' in message &&
            message.type === 'end' &&
            'expiresAt' in message &&
            message.expiresAt === expiresAt
          )
            this.invalidate(generation, 'peer');
        };
      }
    } catch {
      // A restricted browser can disable this advisory channel. The deadline and server checks remain active.
    }
    const timer = setTimeout(
      () => this.invalidate(generation, 'expired'),
      Math.min(remaining, 2147483647),
    );
    const check = (): void => {
      if (Date.now() >= Date.parse(expiresAt)) this.invalidate(generation, 'expired');
    };
    globalThis.addEventListener?.('pageshow', check);
    globalThis.addEventListener?.('focus', check);
    const notify = (reason: 'expired' | 'logout' | 'peer'): void => {
      try {
        if (reason !== 'peer') peer?.postMessage({ type: 'end', expiresAt });
      } catch {
        // Sign-out must still revoke the local view when peer delivery is unavailable.
      } finally {
        dispose();
        onEnd(reason);
      }
    };
    const dispose = (): void => {
      clearTimeout(timer);
      globalThis.removeEventListener?.('pageshow', check);
      globalThis.removeEventListener?.('focus', check);
      peer?.close();
      if (this.onSessionEnd === notify) this.onSessionEnd = null;
      if (this.stopObserving === dispose) this.stopObserving = null;
    };
    this.onSessionEnd = notify;
    this.stopObserving = dispose;
    return dispose;
  }

  async connect(signal?: AbortSignal): Promise<void> {
    const attempt = ++this.generation;
    this.csrf = null;
    this.expiresAt = null;
    this.stopObserving?.();
    const session = await this.get('/api/session', sessionSchema, signal);
    signal?.throwIfAborted();
    if (attempt !== this.generation) throw new DOMException('Session replaced', 'AbortError');
    this.csrf = session.csrfToken;
    this.expiresAt = session.expiresAt;
  }

  async get<T>(path: string, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
    return boundedRequest('read', signal, (active) =>
      this.request(path, schema, { method: 'GET', signal: active }),
    );
  }

  async write<T>(
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
    method = 'POST',
    signal?: AbortSignal,
  ): Promise<T> {
    if (!this.csrf)
      throw new RequestFailure('AUTH_REQUIRED', '请从应用启动时显示的认证链接打开工作台。');
    signal?.throwIfAborted();
    const csrf = this.csrf;
    requireFiniteJson(body);
    // A local exit hides private views immediately, even if revocation cannot be acknowledged.
    if (path === '/api/logout' && method === 'POST') this.invalidate(this.generation, 'logout');
    return boundedRequest('write', signal, (active) =>
      this.request(path, schema, {
        method,
        headers: { 'content-type': 'application/json', 'x-trading-csrf': csrf },
        body: JSON.stringify(body),
        signal: active,
      }),
    );
  }

  async events(
    path: string,
    onEvent: (event: ChatStreamEvent) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const route = path.match(/^\/api\/chats\/([^/]+)\/turns\/([^/]+)\/events\?/);
    if (!route || path.includes('://') || path.includes('#'))
      throw new Error('Unsupported event route.');
    const url = new URL(path, 'https://local.invalid');
    if (
      !validRequestTarget('GET', url) ||
      [...url.searchParams.keys()].some((k) => k !== 'after' && k !== 'allowedScopes')
    )
      throw new Error('Unsupported event route.');
    const chatId = ResourceIdSchema.parse(decodeURIComponent(route[1]!));
    const turnId = ResourceIdSchema.parse(decodeURIComponent(route[2]!));
    const query = ChatStreamQuerySchema.parse({
      after: url.searchParams.get('after') ?? '0',
      allowedScopes: scopeParameter.parse(url.searchParams.get('allowedScopes') ?? ''),
    });
    let cursor = query.after;
    const generation = this.generation;
    return boundedRequest('read', signal, async (active, renew) => {
      const response = await this.transport(path, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: { accept: 'text/event-stream' },
        signal: active,
      });
      active.throwIfAborted();
      if (!response.ok) {
        if (response.status === 401) this.invalidate(generation, 'expired');
        const failure = ApiErrorSchema.safeParse(await readBody(response, active));
        throw failure.success
          ? new RequestFailure(
              failure.data.error.code,
              failure.data.error.message,
              failure.data.traceId,
            )
          : new RequestFailure('REQUEST_FAILED', '事件读取失败。');
      }
      if (
        !response.body ||
        response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
          'text/event-stream'
      )
        throw new RequestFailure('INVALID_RESPONSE', '服务未返回事件流。');
      await readEventStream(
        response.body,
        (event) => {
          if (
            event.chatId !== chatId ||
            event.taskId !== turnId ||
            event.sequence <= cursor ||
            event.requiredScopes.some((scope) => !query.allowedScopes.includes(scope))
          )
            throw new RequestFailure('INVALID_RESPONSE', '事件顺序或归属不符合约定。');
          if (generation !== this.generation)
            throw new DOMException('Session replaced', 'AbortError');
          onEvent(event);
          cursor = event.sequence;
        },
        active,
        renew,
      );
    }).catch((error: unknown) => {
      if (
        signal.aborted ||
        error instanceof RequestFailure ||
        (error instanceof DOMException && error.name === 'AbortError')
      )
        throw error;
      throw new ConnectionFailure('STREAM_INTERRUPTED');
    });
  }

  async logout(): Promise<void> {
    await this.write('/api/logout', {}, LogoutViewSchema);
  }

  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: RequestInit & { signal: AbortSignal },
  ): Promise<T> {
    if (
      !path.startsWith('/api/') ||
      path.includes('://') ||
      path.includes('#') ||
      path.includes('\\') ||
      !new URL(path, 'https://local.invalid').pathname.startsWith('/api/')
    )
      throw new Error('Only local explicit API paths are supported.');
    const generation = this.generation;
    let response: Response;
    try {
      response = await this.transport(path, {
        ...init,
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
      });
    } catch {
      init.signal.throwIfAborted();
      throw new ConnectionFailure(init.method === 'GET' ? 'READ_INTERRUPTED' : 'WRITE_INTERRUPTED');
    }
    init.signal.throwIfAborted();
    if (generation !== this.generation) throw new DOMException('Session replaced', 'AbortError');
    if (response.status === 401) this.invalidate(generation, 'expired');
    const responseGeneration = this.generation;
    const value = await readBody(response, init.signal);
    init.signal.throwIfAborted();
    if (responseGeneration !== this.generation)
      throw new DOMException('Session replaced', 'AbortError');
    if (!response.ok) {
      const failure = ApiErrorSchema.safeParse(value);
      throw failure.success
        ? new RequestFailure(
            failure.data.error.code,
            failure.data.error.message,
            failure.data.traceId,
          )
        : new RequestFailure('REQUEST_FAILED', '请求未完成，请刷新当前状态。');
    }
    const result = z
      .strictObject({ ok: z.literal(true), data: schema, traceId: z.string().min(1).max(160) })
      .safeParse(value);
    if (!result.success)
      throw new RequestFailure(
        'INVALID_RESPONSE',
        '返回数据与界面契约不符，操作状态需要重新核对。',
      );
    return result.data.data;
  }
}
