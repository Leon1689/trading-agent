import {
  SessionViewSchema,
  LogoutViewSchema,
} from '../../../packages/contracts/src/workbench-views.ts';
import { HumanAccountSelection } from '../../../packages/application/src/account-selection.ts';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Hono, MiddlewareHandler } from 'hono';
import { EmptyBodySchema } from '../../../packages/contracts/src/api.ts';
import { ApiFailure, readJson } from './http.ts';
import type { ApiEnv, ApiSession } from './http.ts';

export interface BrowserSecurityOptions {
  readonly origin: string | (() => string);
  readonly launchToken: string;
  readonly requestBytes?: number;
  readonly sessionTtlMs?: number;
  readonly signal?: AbortSignal;
  readonly now?: () => number;
}
export const SESSION_COOKIE = 'trading_agent_session';
export const CSRF_HEADER = 'x-trading-csrf';
const equal = (left: string, right: string): boolean => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};
export class BrowserSessions {
  private readonly sessions = new Map<string, ApiSession>();
  private readonly options: BrowserSecurityOptions;
  readonly requestBytes: number;
  readonly now: () => number;

  constructor(options: BrowserSecurityOptions) {
    if (options.launchToken.length < 32)
      throw new Error('The launch token requires at least 32 random characters.');
    this.options = options;
    this.requestBytes = options.requestBytes ?? 16_000_000;
    this.now = options.now ?? Date.now;
    if (
      !Number.isSafeInteger(this.requestBytes) ||
      this.requestBytes < 1 ||
      this.requestBytes > 32_000_000
    ) {
      throw new Error('requestBytes must be an integer between 1 and 32000000.');
    }
    const ttl = options.sessionTtlMs ?? 8 * 3_600_000;
    if (!Number.isSafeInteger(ttl) || ttl < 1 || ttl > 24 * 3_600_000)
      throw new Error('Invalid session lifetime.');
  }

  private origin(): URL {
    const value =
      typeof this.options.origin === 'function' ? this.options.origin() : this.options.origin;
    const url = new URL(value);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.origin !== value
    )
      throw new Error('The API requires an explicit loopback origin.');
    return url;
  }

  private purge(): void {
    for (const [id, session] of this.sessions) {
      if (session.expiresAt <= this.now()) {
        session.controller.abort();
        this.sessions.delete(id);
      }
    }
  }

  readonly boundary: MiddlewareHandler<ApiEnv> = async (context, next) => {
    context.set('traceId', randomUUID());
    context.set('requestTaskId', randomUUID());
    context.header('x-trading-trace-id', context.get('traceId'));
    context.header('x-trading-request-id', context.get('requestTaskId'));
    context.header('cache-control', 'no-store');
    context.header('x-content-type-options', 'nosniff');
    context.header('referrer-policy', 'no-referrer');
    context.header('x-frame-options', 'DENY');
    if (this.options.signal?.aborted)
      throw new ApiFailure('CLOSING', 'The application is shutting down.', 503);
    const origin = this.origin();
    if (
      new URL(context.req.url).origin !== origin.origin ||
      context.req.header('host') !== origin.host
    ) {
      throw new ApiFailure(
        'HOST_DENIED',
        'The request authority does not match this application.',
        403,
      );
    }
    const requestOrigin = context.req.header('origin');
    if (
      (requestOrigin !== undefined && requestOrigin !== origin.origin) ||
      context.req.header('sec-fetch-site') === 'cross-site'
    ) {
      throw new ApiFailure('ORIGIN_DENIED', 'Cross-site requests are not permitted.', 403);
    }
    await next();
    context.header('x-trading-trace-id', context.get('traceId'));
    context.header('x-trading-request-id', context.get('requestTaskId'));
  };

  readonly authenticate: MiddlewareHandler<ApiEnv> = async (context, next) => {
    this.purge();
    const cookies = (context.req.header('cookie') ?? '')
      .split(';')
      .map((value) => value.trim())
      .filter((value) => value.startsWith(`${SESSION_COOKIE}=`));
    const id = cookies.length === 1 ? cookies[0]?.slice(SESSION_COOKIE.length + 1) : undefined;
    const session = id ? this.sessions.get(id) : undefined;
    if (!session)
      throw new ApiFailure(
        'AUTH_REQUIRED',
        'Open the authentication link printed at application startup.',
        401,
      );
    context.set('session', session);
    const signals = [
      context.req.raw.signal,
      session.controller.signal,
      AbortSignal.timeout(Math.max(1, session.expiresAt - this.now())),
    ];
    if (this.options.signal) signals.push(this.options.signal);
    context.set('human', {
      actor: 'human',
      humanSessionId: session.id,
      traceId: context.get('traceId'),
      signal: AbortSignal.any(signals),
    });
    if (!['GET', 'HEAD'].includes(context.req.method)) {
      if (context.req.header('origin') !== this.origin().origin)
        throw new ApiFailure('ORIGIN_REQUIRED', 'An exact application Origin is required.', 403);
      if (!equal(context.req.header(CSRF_HEADER) ?? '', session.csrf))
        throw new ApiFailure('CSRF_DENIED', 'The browser request token is invalid.', 403);
      if (!/^application\/json(?:\s*;|$)/i.test(context.req.header('content-type') ?? '')) {
        throw new ApiFailure('CONTENT_TYPE_REQUIRED', 'Requests require application/json.', 415);
      }
    }
    await next();
  };

  registerLogin(app: Hono<ApiEnv>): void {
    app.get('/auth', (context) => {
      const params = new URL(context.req.url).searchParams;
      if (params.size !== 1 || !equal(params.get('token') ?? '', this.options.launchToken)) {
        throw new ApiFailure('AUTH_REQUIRED', 'The launch link is invalid.', 401);
      }
      this.purge();
      if (this.sessions.size >= 8)
        throw new ApiFailure('SESSION_LIMIT', 'Too many active browser sessions.', 429);
      const ttl = this.options.sessionTtlMs ?? 8 * 3_600_000;
      const session: ApiSession = {
        accountSelection: new HumanAccountSelection(),
        id: randomBytes(32).toString('base64url'),
        csrf: randomBytes(32).toString('base64url'),
        expiresAt: this.now() + ttl,
        controller: new AbortController(),
      };
      this.sessions.set(session.id, session);
      const secure = this.origin().protocol === 'https:' ? '; Secure' : '';
      context.header(
        'set-cookie',
        `${SESSION_COOKIE}=${session.id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(ttl / 1000)}${secure}`,
      );
      return context.redirect('/', 303);
    });
  }

  registerSession(app: Hono<ApiEnv>): void {
    app.get('/api/session', (context) => {
      const session = context.get('session');
      return context.json({
        ok: true,
        data: SessionViewSchema.parse({
          csrfToken: session.csrf,
          expiresAt: new Date(session.expiresAt).toISOString(),
        }),
        traceId: context.get('traceId'),
      });
    });
    app.post('/api/logout', async (context) => {
      await readJson(context, EmptyBodySchema, this.requestBytes);
      const session = context.get('session');
      this.sessions.delete(session.id);
      session.controller.abort();
      context.header(
        'set-cookie',
        `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
      );
      return context.json({
        ok: true,
        data: LogoutViewSchema.parse({ loggedOut: true }),
        traceId: context.get('traceId'),
      });
    });
  }
}
