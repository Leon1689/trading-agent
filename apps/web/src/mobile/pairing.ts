// The text travelling from the phone to the desktop contains encrypted data only.
// A service worker supplies the subscription. No secret is accepted as URL input.
export const pairingLabel = 'trading-agent-iphone-v1';
export function encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
export function decode(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[\w-]{1,1024}$/.test(value)) throw new Error('FORMAT');
  const decoded = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  );
  if (encode(decoded) !== value) throw new Error('FORMAT');
  return decoded;
}
export function parseInvite(value: string): {
  challenge: Uint8Array<ArrayBuffer>;
  vapid: Uint8Array<ArrayBuffer>;
  receiver: Uint8Array<ArrayBuffer>;
} {
  const match = /^ta1\.([\w-]{22})\.([\w-]{87})\.([\w-]{87})$/.exec(value);
  if (!match) throw new Error('FORMAT');
  const challenge = decode(match[1]!);
  const vapid = decode(match[2]!);
  const receiver = decode(match[3]!);
  if (vapid[0] !== 4 || receiver[0] !== 4 || match[2] === match[3]) throw new Error('KEY');
  return { challenge, vapid, receiver };
}
export function sameSender(subscription: PushSubscription, invite: string): boolean {
  const key = subscription.options.applicationServerKey;
  return !!key && encode(new Uint8Array(key)) === encode(parseInvite(invite).vapid);
}
export async function sealSubscription(
  value: string,
  subscription: PushSubscription,
): Promise<string> {
  const { receiver, challenge } = parseInvite(value);
  if (
    !sameSender(subscription, value) ||
    !/^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9_-]{16,2048}$/.test(subscription.endpoint)
  )
    throw new Error('RECIPIENT');
  const payload = subscription.toJSON();
  if (!payload.keys?.p256dh || !payload.keys.auth || payload.endpoint !== subscription.endpoint)
    throw new Error('KEY');
  const text = new TextEncoder();
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
    'deriveBits',
  ]);
  const remote = await crypto.subtle.importKey(
    'raw',
    receiver,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const raw = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: remote },
    pair.privateKey,
    256,
  );
  const seed = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  const aes = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: challenge, info: text.encode(pairingLabel) },
    seed,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = JSON.stringify({
    endpoint: payload.endpoint,
    p256dh: payload.keys.p256dh,
    auth: payload.keys.auth,
  });
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: text.encode(value) },
    aes,
    text.encode(plaintext),
  );
  const sender = await crypto.subtle.exportKey('raw', pair.publicKey);
  return [
    'ta2',
    encode(challenge),
    encode(new Uint8Array(sender)),
    encode(iv),
    encode(new Uint8Array(cipher)),
  ].join('.');
}
