import { createDecipheriv, createECDH, hkdfSync, randomBytes, type ECDH } from 'node:crypto';
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import {
  ApplePairingSchema,
  EnrollPhoneSchema,
  ReceiptCheckSchema,
  type ReceiptStatus,
  EncryptedReplySchema,
  PhoneSubscriptionSchema,
  appleAlert,
  type ApplePairing,
  type PhoneSubscription,
} from '../../contracts/src/phone-push.ts';
import { collectReceipt } from './receipt-client.ts';
import { decodeWireJson } from '../../contracts/src/wire-json.ts';

import type {
  NotificationPushService,
  PushHuman,
} from '../../application/src/notification-push.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { manualNotification, type PushStore } from './notification-push.ts';
type Vapid = ReturnType<typeof generateVAPIDKeys>;
interface Session {
  expiry: number;
  cancel: AbortController;
  release(): void;
}
import { alertCode, createAlertExchange, mistake, type PendingTransfer } from './phone-exchange.ts';
type Pending = Session &
  PendingTransfer & {
    state: 'WAITING';
    receiver: ECDH;
    invite: string;
    vapid: Vapid;
    retrieving?: boolean;
  };
type Active = Session & { state: 'PAIRED'; service: NotificationPushService };
type Link = Pending | Active;
import type { AppleOwner, PhoneAlertPort } from '../../application/src/phone-alerts.ts';
const off: ApplePairing = { state: 'OFF', invite: null, expiresAt: null };
function stop(): never {
  throw new TradingError(
    'PHONE_PAIRING_REQUIRED',
    '手机提醒连接无效或已过期。请在个人手机和电脑重新核对。',
    409,
  );
}
function fromPart(value: string, size?: number): Buffer {
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.toString('base64url') !== value || (size !== undefined && bytes.length !== size))
    stop();
  return bytes;
}
function decode(p: Pending, input: string): PhoneSubscription {
  try {
    const { reply } = EncryptedReplySchema.parse({ reply: input });
    const [, salt, point, nonce, body] = reply.split('.');
    if (salt !== p.invite.split('.')[1] || !point || !salt || !nonce || !body) stop();
    const publicKey = fromPart(point, 65);
    if (publicKey[0] !== 4) stop();
    const secret = p.receiver.computeSecret(publicKey);
    const key = hkdfSync('sha256', secret, fromPart(salt, 16), 'trading-agent-iphone-v1', 32);
    const aes = createDecipheriv('aes-256-gcm', key, fromPart(nonce, 12));
    const encrypted = fromPart(body);
    aes.setAAD(Buffer.from(p.invite));
    aes.setAuthTag(encrypted.subarray(-16));
    const sub = PhoneSubscriptionSchema.parse(
      decodeWireJson(Buffer.concat([aes.update(encrypted.subarray(0, -16)), aes.final()])),
    );
    fromPart(sub.auth, 16);
    const deviceKey = fromPart(sub.p256dh, 65);
    if (deviceKey[0] !== 4) stop();
    p.receiver.computeSecret(deviceKey);
    return sub;
  } catch {
    stop();
  }
}
async function dispatch(
  subscription: PhoneSubscription,
  vapid: Vapid,
  send: typeof fetch,
  signal: AbortSignal,
  expired: () => void,
): Promise<'QUEUED' | 'REJECTED' | 'UNKNOWN'> {
  const { endpoint, auth, p256dh } = subscription;
  const request = generateRequestDetails({ endpoint, keys: { auth, p256dh } }, appleAlert, {
    TTL: 60,
    urgency: 'normal',
    contentEncoding: 'aes128gcm',
    vapidDetails: { ...vapid, subject: 'https://github.com/Leon1689/trading-agent' },
  });
  if (
    request.method !== 'POST' ||
    request.endpoint !== endpoint ||
    !request.body.length ||
    request.body.length > 4096
  )
    stop();
  const headers = new Headers();
  for (const [name, v] of Object.entries(request.headers)) headers.set(name, String(v));
  const active = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  active.throwIfAborted();
  const response = await send(endpoint, {
    method: 'POST',
    headers,
    body: Uint8Array.from(request.body),
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal: active,
  });
  void response.body?.cancel().catch(() => undefined);
  if (active.aborted || response.redirected || (response.url && response.url !== endpoint))
    return 'UNKNOWN';
  if (response.status === 201) return 'QUEUED';
  if (response.status === 410 || response.status === 404) expired();
  return response.status >= 400 && response.status < 500 ? 'REJECTED' : 'UNKNOWN';
}
/** One volatile recipient per desktop session. No endpoint or key enters history or diagnostics. */
export function createApplePush(
  store: PushStore,
  now: () => number,
  send: typeof fetch = fetch,
): PhoneAlertPort {
  const sessions = new Map<string, Link>();
  function live(user: PushHuman): Link | undefined {
    if (!user?.humanSessionId || user.actor !== 'human' || user.signal.aborted) stop();
    const p = sessions.get(user.humanSessionId);
    if (p && (p.expiry <= now() || p.cancel.signal.aborted)) {
      p.release();
      return;
    }
    return p;
  }
  function lease(owner: AppleOwner, until: number): Session {
    const expiry = Math.min(until, owner.expiresAt);
    if (owner.revoked.aborted || !Number.isSafeInteger(expiry) || expiry <= now()) stop();
    const cancel = new AbortController();
    function release(): void {
      if (sessions.get(owner.humanSessionId)?.cancel === cancel)
        sessions.delete(owner.humanSessionId);
      clearTimeout(timer);
      owner.revoked.removeEventListener('abort', release);
      cancel.abort();
    }
    const timer = setTimeout(release, expiry - now());
    timer.unref?.();
    owner.revoked.addEventListener('abort', release, { once: true });
    return { expiry, cancel, release };
  }
  function state(user: PushHuman): ApplePairing {
    const p = live(user);
    if (!p) return off;
    return ApplePairingSchema.parse({
      state: p.state,
      expiresAt: new Date(p.expiry).toISOString(),
      invite: p.state === 'WAITING' ? p.invite : null,
    });
  }
  function target(user: PushHuman): NotificationPushService {
    const active = live(user);
    if (active?.state !== 'PAIRED') stop();
    return active.service;
  }
  return {
    exchange: createAlertExchange(
      now,
      () => Array.from(sessions.values()).filter((s): s is Pending => s.state === 'WAITING'),
      decode,
      stop,
    ),
    state,
    invite(owner) {
      const previous = live(owner);
      if (previous?.state === 'PAIRED') stop();
      if (!previous) {
        const receiver = createECDH('prime256v1');
        const vapid = generateVAPIDKeys();
        const invite = [
          'ta1',
          randomBytes(16).toString('base64url'),
          vapid.publicKey,
          receiver.generateKeys().toString('base64url'),
        ].join('.');
        sessions.set(owner.humanSessionId, {
          ...lease(owner, now() + 5 * 60_000),
          state: 'WAITING',
          invite,
          receiver,
          vapid,
        });
      }
      return state(owner);
    },
    async verify(input, owner): Promise<ReceiptStatus> {
      const p = live(owner);
      if (p?.state !== 'WAITING' || owner.revoked.aborted) return { status: 'EXPIRED' };
      const data = ReceiptCheckSchema.parse(input);
      const mismatch = (): ReceiptStatus => {
        mistake(p);
        return { status: p.cancel.signal.aborted ? 'EXPIRED' : 'MISMATCH' };
      };
      if ('reply' in data) {
        if (p.connection) return { status: 'MISMATCH' };
        try {
          decode(p, data.reply);
          return { status: 'MATCH' };
        } catch {
          return mismatch();
        }
      }
      if (p.receipt) return alertCode(p.receipt) === data.code ? { status: 'MATCH' } : mismatch();
      // A private peer must never fall back to the public service.
      if (p.connection || data.via === 'DIRECT') return { status: 'MISMATCH' };
      if (p.retrieving) return { status: 'BUSY' };
      p.retrieving = true;
      try {
        const reply = await collectReceipt(
          p.invite,
          data.code,
          AbortSignal.any([owner.revoked, p.cancel.signal]),
          send,
        );
        if (
          owner.revoked.aborted ||
          p.cancel.signal.aborted ||
          p.expiry <= now() ||
          sessions.get(owner.humanSessionId) !== p
        )
          return { status: 'EXPIRED' };
        if (p.connection || p.receipt) return { status: 'MISMATCH' };
        if (!reply || alertCode(reply) !== data.code) return mismatch();
        decode(p, reply);
        // Only this desktop's current invitation can use this already authenticated packet.
        // Keep it in memory for edits or interrupted checks. No authorization is created here.
        p.receipt = reply;
        return { status: 'MATCH' };
      } catch {
        return { status: p.cancel.signal.aborted || p.expiry <= now() ? 'EXPIRED' : 'UNAVAILABLE' };
      } finally {
        p.retrieving = false;
      }
    },
    enroll(input, owner) {
      const p = live(owner);
      if (p?.state !== 'WAITING') stop();
      const data = EnrollPhoneSchema.safeParse(input);
      if (!data.success) stop();
      let packet: string;
      if ('code' in data.data) {
        if (!p.receipt) stop();
        if (alertCode(p.receipt) !== data.data.code) {
          mistake(p);
          stop();
        }
        packet = p.receipt;
      } else {
        if (p.connection) stop();
        packet = data.data.reply;
      }
      const sub = decode(p, packet);
      const vapid = p.vapid;
      p.release();
      const active = lease(owner, now() + 8 * 3600000);
      const paired = (): boolean => !active.cancel.signal.aborted && active.expiry > now();
      const service = manualNotification(
        store,
        now,
        {
          channel: () => ({
            mode: 'MANUAL_ONLY',
            provider: 'APPLE_WEB_PUSH',
            state: paired() ? 'CONFIGURED' : 'OFF',
          }),
          verify: async (signal) => !signal.aborted && paired(),
          send: (signal) =>
            dispatch(
              sub,
              vapid,
              send,
              AbortSignal.any([signal, active.cancel.signal]),
              active.release,
            ),
        },
        appleAlert,
      );
      sessions.set(owner.humanSessionId, { ...active, state: 'PAIRED', service });
      return state(owner);
    },
    revoke(user) {
      live(user)?.release();
      return off;
    },
    preview: (notice, user) => target(user).preview(notice, user),
    deliver: (input, user) => target(user).deliver(input, user),
  };
}
