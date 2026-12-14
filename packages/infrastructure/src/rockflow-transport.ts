import { delay as wait } from './read-transport.ts';
import { RockflowRequestSchema, RockflowVersionSchema } from '../../contracts/src/rockflow-read.ts';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import { parseWireJson } from '../../contracts/src/wire-json.ts';
import { parseProviderJson } from '../../contracts/src/bounded-json.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';
import { reject } from './provider-values.ts';

const endpoint = 'https://mcp.rockflow.ai/';
export function rockflowJson(text: string, exact: boolean): unknown {
  const decoded = parseWireJson(text, (_key, value, context) => {
    if (!exact || typeof value !== 'number') return value;
    if (context?.source === undefined) throw new SyntaxError();
    return context.source;
  });
  const value = parseProviderJson(decoded);
  if (value === null) reject('UPSTREAM_SCHEMA', 'RockFlow returned invalid JSON', 502);
  return value;
}
function singleEvent(text: string): string {
  const payload: string[] = [];
  let ended = false;
  for (const line of text.split(/\r\n?|\n/)) {
    if (line.startsWith(':')) continue;
    if (!line) {
      if (payload.length) ended = true;
      continue;
    }
    if (ended) reject('UPSTREAM_SCHEMA', 'Multiple RockFlow events are unsupported', 502);
    if (line.startsWith('data:')) payload.push(line.slice(5).replace(/^ /, ''));
    else if (!/^(?:id: ?[\x21-\x7e]{1,200}|event: ?message|retry: ?\d{1,8})$/.test(line))
      reject('UPSTREAM_SCHEMA', 'Unsupported RockFlow event', 502);
  }
  if (!ended) reject('UPSTREAM_SCHEMA', 'Incomplete RockFlow event', 502);
  return payload.join('\n');
}
async function bounded(response: Response, max: number): Promise<string> {
  if (Number(response.headers.get('content-length')) > max) {
    void response.body?.cancel().catch(() => {});
    reject('RESPONSE_TOO_LARGE', 'RockFlow response exceeds the byte limit', 502);
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let result = '';
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > max)
        reject('RESPONSE_TOO_LARGE', 'RockFlow response exceeds the byte limit', 502);
      result += decoder.decode(part.value, { stream: true });
    }
    return result + decoder.decode();
  } finally {
    void reader.cancel().catch(() => {});
  }
}

type Limits = ProviderSettings['limits'];
/** A single bounded read session. There is no public URL, arbitrary POST or callback to the model. */
export function createRockflowSessionRunner(limits: Limits, fetchImpl: typeof fetch) {
  let next = 0;
  return async function run<T>(
    token: string,
    signal: AbortSignal | undefined,
    work: (post: (message: unknown, version: string) => Promise<unknown>) => Promise<T>,
  ): Promise<T> {
    if (!/^[A-Za-z0-9._~+\/-]{16,8192}={0,2}$/.test(token))
      reject('UNCONFIGURED', 'A dedicated RockFlow token is required', 503);
    const controller = new AbortController();
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const timer = setTimeout(() => controller.abort(), limits.timeoutMs);
    let session: string | undefined;
    const interrupted = (): ProviderError =>
      signal?.aborted
        ? new ProviderError('ABORTED', 'RockFlow read cancelled', 499)
        : new ProviderError('TIMEOUT', 'RockFlow read timed out', 504);
    const stop = new Promise<never>((_, fail) => {
      if (combined.aborted) fail(interrupted());
      else combined.addEventListener('abort', () => fail(interrupted()), { once: true });
    });
    const post = async (message: unknown, version: string): Promise<unknown> => {
      const parsed = RockflowRequestSchema.safeParse(message);
      if (!parsed.success || !RockflowVersionSchema.safeParse(version).success)
        reject('UNSUPPORTED', 'Unsupported RockFlow operation', 400);
      const request = parsed.data;
      const initial = request.method === 'initialize';
      const now = Date.now();
      const delay = Math.max(0, next - now);
      if (delay >= limits.timeoutMs) reject('TIMEOUT', 'RockFlow throttle exceeds timeout', 504);
      next = now + delay + limits.minIntervalMs;
      if (delay) await wait(delay, combined);
      combined.throwIfAborted();
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...(!initial ? { 'MCP-Protocol-Version': version } : {}),
          ...(session ? { 'MCP-Session-Id': session } : {}),
        },
        body: JSON.stringify(request),
        signal: combined,
      });
      if (response.redirected || (response.url && response.url !== endpoint) || !response.ok) {
        void response.body?.cancel().catch(() => {});
        if ([401, 403].includes(response.status))
          reject('UPSTREAM_AUTH', 'RockFlow authorization unavailable', 502);
        reject('UPSTREAM_HTTP', 'RockFlow read failed', 502);
      }
      const sid = response.headers.get('mcp-session-id');
      if (sid !== null) {
        if (
          !/^[\x21-\x7e]{1,512}$/.test(sid) ||
          (!initial && session !== sid) ||
          sid.includes(token)
        )
          reject('UPSTREAM_SCHEMA', 'RockFlow session identity changed', 502);
        session = sid;
      }
      const text = await bounded(response, limits.maxBytes);
      if (request.method === 'notifications/initialized') {
        if (response.status !== 202 || text !== '')
          reject('UPSTREAM_SCHEMA', 'RockFlow initialization not accepted', 502);
        return null;
      }
      const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      if (response.status !== 200 || (type !== 'text/event-stream' && type !== 'application/json'))
        reject('UPSTREAM_SCHEMA', 'Unsupported RockFlow response type', 502);
      const value = rockflowJson(
        type === 'text/event-stream' ? singleEvent(text) : text,
        request.method === 'tools/call',
      );
      const echo = JSON.stringify(value);
      if (echo.includes(token) || (session && session.length >= 12 && echo.includes(session)))
        reject('UPSTREAM_SCHEMA', 'Unsafe RockFlow response', 502);
      return value;
    };
    try {
      return await Promise.race([stop, work(post)]);
    } catch (error) {
      if (combined.aborted) throw interrupted();
      if (error instanceof ProviderError) throw error;
      if (error instanceof SyntaxError)
        reject('UPSTREAM_SCHEMA', 'RockFlow response is invalid', 502);
      reject('UPSTREAM_NETWORK', 'RockFlow transport failed', 502);
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  };
}
