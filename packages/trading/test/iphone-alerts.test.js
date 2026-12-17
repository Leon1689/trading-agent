import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { fixture, notice, content, consent } from './notification-push-fixture.js';
import { createApplePush } from '../../infrastructure/src/phone-push.ts';
import { parseInvite, sealSubscription, sameSender } from '../../../apps/web/src/mobile/pairing.ts';

const approved = 'SEND_ONE_GENERIC_NOTICE_TO_MY_IPHONE';
function subscription(code, endpoint) {
  const device = createECDH('prime256v1');
  const payload = {
    endpoint: endpoint ?? 'https://web.push.apple.com/' + randomBytes(25).toString('base64url'),
    keys: {
      p256dh: device.generateKeys().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
  };
  return {
    ...payload,
    options: { applicationServerKey: parseInvite(code).vapid.buffer },
    toJSON: () => payload,
  };
}
function setup(t, status = 201) {
  const f = fixture(t);
  const client = new AbortController();
  const user = { ...f.human, revoked: client.signal, expiresAt: f.now() + 3600_000 };
  const calls = [];
  const apple = createApplePush(f.store, f.now, async (target, options) => {
    calls.push({ target, options });
    if (status === 'stopped') throw new Error('synthetic interruption');
    return new Response(null, { status });
  });
  async function pair() {
    const { invite } = apple.invite(user);
    const sub = subscription(invite);
    const reply = await sealSubscription(invite, sub);
    assert.ok(reply.startsWith('ta2.'));
    for (const s of [sub.endpoint, sub.keys.auth, sub.keys.p256dh]) assert.ok(!reply.includes(s));
    assert.equal(apple.enroll({ reply, consent: 'MY_PERSONAL_IPHONE' }, user).state, 'PAIRED');
    assert.equal(apple.state(user).invite, null);
    assert.equal(calls.length, 0);
    return sub;
  }
  return { ...f, user, apple, client, calls, pair };
}
test('one encrypted Web Push uses only the enrolled Apple endpoint and an active per-notice desktop confirmation', async (t) => {
  const f = setup(t);
  const { apple, user, calls } = f;
  assert.equal(apple.state(user).state, 'OFF');
  assert.throws(() => apple.preview(notice, user));
  const sub = await f.pair();
  const { permit } = apple.preview(notice, user);
  assert.ok(permit);
  await assert.rejects(apple.deliver({ ...permit, consent }, user));
  assert.throws(() => apple.preview(notice, { ...user, humanSessionId: 'not-owner' }));
  assert.equal(calls.length, 0);
  const status = await apple.deliver({ ...permit, consent: approved }, user);
  assert.equal(status.status, 'QUEUED');
  assert.equal(calls.length, 1);
  const { target, options } = calls[0];
  assert.equal(target, sub.endpoint);
  assert.equal(options.method, 'POST');
  assert.equal(options.redirect, 'error');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.headers.get('Content-Encoding'), 'aes128gcm');
  assert.equal(options.headers.get('TTL'), '60');
  assert.ok(options.headers.get('Authorization')?.startsWith('vapid '));
  assert.ok(options.body.length < 4096 && options.body.length > 90);
  const state = JSON.stringify([status, apple.state(user), apple.preview(notice, user)]);
  for (const privateText of [
    notice.id,
    content.title,
    content.message,
    user.humanSessionId,
    sub.keys.auth,
    sub.keys.p256dh,
  ]) {
    assert.ok(!Buffer.from(options.body).toString().includes(privateText));
    if (privateText !== notice.id) assert.ok(!state.includes(privateText));
  }
  await assert.rejects(apple.deliver({ ...permit, consent: approved }, user));
  assert.equal(f.preview().status, 'RECORDED');
  assert.equal(calls.length, 1);
});
test('Apple subscription cannot be moved to another session, edited, substituted with a URL, or silently renewed', async (t) => {
  const f = setup(t);
  const { apple, user } = f;
  const { invite } = apple.invite(user);
  const device = subscription(invite);
  const receipt = await sealSubscription(invite, device);
  const other = { ...user, humanSessionId: 'other' };
  const second = apple.invite(other);
  assert.equal(sameSender(device, second.invite), false);
  await assert.rejects(sealSubscription(second.invite, device));
  for (const endpoint of [
    'https://localhost:5001/test',
    'https://web.push.apple.com@elsewhere.invalid/0123456789abcdefgh',
    'https://web.push.apple.com/0123456789abcdefgh?query=x',
    'https://example.invalid/abcdefgh1234567890',
  ])
    await assert.rejects(sealSubscription(invite, subscription(invite, endpoint)));
  const changed = receipt.slice(0, -3) + (receipt.at(-3) === 'a' ? 'b' : 'a') + receipt.slice(-2);
  for (const bad of [
    { reply: receipt },
    { reply: changed, consent: 'MY_PERSONAL_IPHONE' },
    { reply: receipt, consent: 'MY_PERSONAL_IPHONE', url: 'https://elsewhere.invalid' },
  ])
    assert.throws(() => apple.enroll(bad, user));
  const valid = { reply: receipt, consent: 'MY_PERSONAL_IPHONE' };
  assert.throws(() => apple.enroll(valid, other));
  f.advance(300001);
  assert.throws(() => apple.enroll(valid, user));
  assert.equal(apple.state(user).state, 'OFF');
  assert.equal(f.calls.length, 0);
});
test('reading, desktop logout and unpairing all invalidate a pending iPhone send', async (t) => {
  for (const mode of ['read', 'logout', 'unpair', 'expired']) {
    const { apple, user, client, advance, pair, calls, store } = setup(t);
    await pair();
    const { permit } = apple.preview(notice, user);
    if (mode === 'read') store.put('notification', notice.id, { ...content, read: true }, 1);
    if (mode === 'logout') client.abort();
    if (mode === 'unpair') apple.revoke(user);
    if (mode === 'expired') advance(60001);
    await assert.rejects(async () => apple.deliver({ ...permit, consent: approved }, user));
    assert.equal(calls.length, 0);
  }
});
test('Apple rejection, expired subscription and unknown response never trigger automatic fallback, replay or a read mark', async (t) => {
  for (const [status, want] of [
    [400, 'REJECTED'],
    [410, 'REJECTED'],
    [503, 'UNKNOWN'],
    ['stopped', 'UNKNOWN'],
  ]) {
    const f = setup(t, status);
    await f.pair();
    const { permit } = f.apple.preview(notice, f.user);
    assert.equal((await f.apple.deliver({ ...permit, consent: approved }, f.user)).status, want);
    assert.equal(f.store.get('notification', notice.id).read, false);
    if (status === 410) assert.equal(f.apple.state(f.user).state, 'OFF');
    assert.equal(f.calls.length, 1);
    assert.equal(f.preview().result.status, want);
  }
});
