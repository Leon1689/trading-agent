import { z } from 'zod';
import { decodeWireJson } from '../../contracts/src/wire-json.ts';
import { pushMessage, PushConfigurationSchema } from '../../contracts/src/notification-push.ts';
import type { NotificationPushPorts } from '../../application/src/notification-push.ts';

const key = z.string().regex(/^[A-Za-z0-9]{30}$/);
const accepted = z.object({
  status: z.literal(1),
  request: z.uuid(),
  errors: z.never().optional(),
});
const recipient = accepted.extend({
  devices: z
    .array(z.string().regex(/^[A-Za-z0-9_-]{1,25}$/))
    .min(1)
    .max(100),
  group: z.never().optional(),
});
const cap = 16_384;

interface TransportOptions {
  env?: Readonly<Record<string, string | undefined>>;
  fetchImpl?: typeof fetch;
}
const rejected = (): Error => new Error('Push receipt unavailable');
function discard(response: Response): void {
  void response.body?.cancel().catch(() => undefined);
}
async function bounded(response: Response, signal: AbortSignal): Promise<unknown> {
  const length = response.headers.get('content-length');
  if (
    (length !== null && (!/^\d+$/.test(length) || Number(length) > cap)) ||
    !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
  ) {
    discard(response);
    throw rejected();
  }
  const reader = response.body?.getReader();
  if (!reader) throw rejected();
  const cancel = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    let bytes = 0;
    const result: Uint8Array[] = [];
    for (let count = 0; count < 1024; count++) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) return decodeWireJson(Buffer.concat(result));
      bytes += chunk.value.byteLength;
      if (bytes > cap) throw rejected();
      if (chunk.value.byteLength) result.push(chunk.value);
    }
    throw rejected();
  } catch {
    cancel();
    throw rejected();
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

function settings(
  config: unknown,
  options: TransportOptions,
): { auth: { token: string; user: string } | null; enabled: boolean } {
  const parsed = PushConfigurationSchema.safeParse(config);
  const enabled = parsed.success && parsed.data.enabled;
  // Read only the two dedicated references, and only after local opt-in.
  const env = options.env ?? process.env;
  const app = enabled ? key.safeParse(env.TRADING_AGENT_PUSHOVER_APP_TOKEN) : null;
  const user = enabled ? key.safeParse(env.TRADING_AGENT_PUSHOVER_USER_KEY) : null;
  const auth =
    app?.success && user?.success && app.data !== user.data
      ? { token: app.data, user: user.data }
      : null;

  return { auth, enabled };
}
export function hasManualPush(config: unknown): boolean {
  return settings(config, {}).auth !== null;
}
export function createPushover(
  config: unknown,
  options: TransportOptions = {},
): Pick<NotificationPushPorts, 'channel' | 'verify' | 'send'> {
  const { auth, enabled } = settings(config, options);
  const post = async (
    kind: 'validate' | 'message',
    parent: AbortSignal,
  ): Promise<{ code: number; body: unknown }> => {
    if (!auth || parent.aborted) throw rejected();
    const url =
      kind === 'validate'
        ? 'https://api.pushover.net/1/users/validate.json'
        : 'https://api.pushover.net/1/messages.json';
    const deadline = new AbortController();
    const signal = AbortSignal.any([parent, deadline.signal]);
    let rejectWait: () => void;
    const stopped = new Promise<never>((_, reject) => {
      rejectWait = () => reject(rejected());
    });
    const cancel = (): void => rejectWait();
    const timeout = setTimeout(() => deadline.abort(), 10_000);
    signal.addEventListener('abort', cancel, { once: true });
    const work = async (): Promise<{ code: number; body: unknown }> => {
      const response = await (options.fetchImpl ?? fetch)(url, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(
          kind === 'validate' ? auth : { ...auth, message: pushMessage, priority: '-1' },
        ).toString(),
        signal,
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      });
      if (signal.aborted || response.redirected || (response.url && response.url !== url)) {
        discard(response);
        throw rejected();
      }
      const body = await bounded(response, signal);
      signal.throwIfAborted();
      return { code: response.status, body };
    };
    try {
      return await Promise.race([stopped, work()]);
    } catch {
      throw rejected();
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
    }
  };
  return {
    channel: () => ({
      provider: 'PUSHOVER',
      mode: 'MANUAL_ONLY',
      state: !enabled ? 'OFF' : auth ? 'CONFIGURED' : 'MISSING_CREDENTIALS',
    }),
    verify: async (signal) => {
      try {
        const { code, body } = await post('validate', signal);
        return code === 200 && recipient.safeParse(body).success;
      } catch {
        return false;
      }
    },
    send: async (signal) => {
      try {
        const { code, body } = await post('message', signal);
        if (code === 200 && accepted.safeParse(body).success) return 'QUEUED';
        if (
          (code === 200 || (code >= 400 && code < 500)) &&
          z.object({ status: z.literal(0) }).safeParse(body).success
        )
          return 'REJECTED';
        return 'UNKNOWN';
      } catch {
        return 'UNKNOWN';
      }
    },
  };
}
