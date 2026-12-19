import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boxReceipt,
  receiptOrigin,
  openReceiptBox,
  takeReceiptToken,
} from '../../contracts/src/receipt-box.ts';
import { createHash, createECDH, randomBytes } from 'node:crypto';
import { fixture, notice, content, consent } from './notification-push-fixture.js';
import { createApplePush } from '../../infrastructure/src/phone-push.ts';
import { parseInvite, sealSubscription, sameSender } from '../../../apps/web/src/mobile/pairing.ts';

import { shortCode } from '../../../apps/web/src/shared/phone-code.ts';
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

test('private alert pairing accepts two 12-digit codes only with the original encrypted receipt and desktop consent', async (t) => {
  const { apple, user, calls } = setup(t);
  const { invite, expiresAt } = apple.invite(user);
  const code = await shortCode(invite);
  const peer = randomBytes(32).toString('hex');
  assert.match(code, /^[0-4]\d{11}$/);
  const bridge = apple.exchange;
  const claim = bridge.claim(code, peer);
  assert.deepEqual(claim, { invite, expiresAt });
  assert.throws(() => bridge.claim(code, randomBytes(32).toString('hex')));
  assert.throws(() => bridge.claim(code, peer));
  const reply = await sealSubscription(invite, subscription(invite));
  const receipt = await shortCode(reply);
  assert.match(receipt, /^[5-9]\d{11}$/);
  const input = { code: receipt, consent: 'MY_PERSONAL_IPHONE' };
  assert.throws(() => apple.enroll(input, user));
  assert.throws(() => bridge.deposit(reply, randomBytes(32).toString('hex')));
  const edited = reply.slice(0, -4) + (reply.at(-4) === 'G' ? 'X' : 'G') + reply.slice(-3);
  assert.throws(() => bridge.deposit(edited, peer));
  assert.deepEqual(bridge.deposit(reply, peer), { code: receipt, expiresAt });
  assert.throws(() => bridge.deposit(reply, peer));
  assert.throws(() => apple.enroll({ reply, consent: input.consent }, user));
  assert.throws(() => apple.enroll({ code: receipt }, user));
  assert.throws(() => apple.enroll(input, { ...user, humanSessionId: 'other' }));
  assert.equal(apple.state(user).state, 'WAITING');
  assert.throws(() => apple.preview(notice, user));
  assert.equal(apple.enroll(input, user).state, 'PAIRED');
  assert.throws(() => apple.enroll(input, user));
  assert.throws(() => bridge.claim(code, peer));
  assert.equal(calls.length, 0);
  assert.equal(apple.preview(notice, user).status, 'READY');
  assert.equal(calls.length, 0);
});
test('pending phone codes fail closed on clock expiry, cancellation, repeated errors or a different invitation', async (t) => {
  for (const mode of ['time', 'cancel', 'logout', 'errors', 'mismatch']) {
    const { apple, user, client, advance, calls } = setup(t);
    const peer = randomBytes(32).toString('hex');
    const { invite } = apple.invite(user);
    const code = await shortCode(invite);
    const { claim, deposit } = apple.exchange;
    claim(code, peer);
    const reply = await sealSubscription(invite, subscription(invite));
    const receipt = await shortCode(reply);
    const input = { code: receipt, consent: 'MY_PERSONAL_IPHONE' };
    if (mode === 'mismatch') {
      const second = { ...user, humanSessionId: 'second' };
      const other = apple.invite(second).invite;
      assert.throws(() => deposit(reply.replace(invite.split('.')[1], other.split('.')[1]), peer));
      const unrelated = await sealSubscription(other, subscription(other));
      assert.throws(() => deposit(unrelated, peer));
      assert.throws(() => apple.enroll(input, second));
      apple.revoke(second);
    }
    deposit(reply, peer);
    if (mode === 'time') advance(300000);
    if (mode === 'cancel' || mode === 'mismatch') apple.revoke(user);
    if (mode === 'logout') client.abort();
    if (mode === 'errors') {
      const wrong = receipt.slice(0, -1) + (receipt.endsWith('9') ? '0' : '9');
      for (let i = 0; i < 3; i++)
        assert.throws(() => apple.enroll({ ...input, code: wrong }, user));
    }
    assert.equal(apple.state(user).state, 'OFF');
    assert.throws(() => apple.enroll(input, user));
    assert.throws(() => deposit(reply, peer));
    assert.equal(calls.length, 0);
  }
});
test('private alert lookups limit guessing and never grant a research or trading session', async (t) => {
  const { apple, user, advance, calls } = setup(t);
  const { invite } = apple.invite(user);
  const actual = await shortCode(invite);
  const wrong = actual.slice(0, -1) + (actual.endsWith('8') ? '7' : '8');
  const peer = randomBytes(32).toString('hex');
  for (let i = 0; i < 12; i++) assert.throws(() => apple.exchange.claim(wrong, peer));
  assert.throws(() => apple.exchange.claim(actual, peer));
  advance(60001);
  const info = apple.exchange.claim(actual, peer);
  assert.deepEqual(Object.keys(info).sort(), ['expiresAt', 'invite']);
  assert.equal(apple.state(user).state, 'WAITING');
  assert.equal(calls.length, 0);
});

async function relayFixture(t, response) {
  const f = fixture(t);
  const user = { ...f.human, revoked: f.client.signal, expiresAt: f.now() + 3600000 };
  const requests = [];
  let box;
  const apple = createApplePush(f.store, f.now, async (url, init) => {
    requests.push({ url, init });
    return response ? response(box) : new Response(box);
  });
  const { invite } = apple.invite(user);
  const sub = subscription(invite);
  const reply = await sealSubscription(invite, sub);
  const code = await shortCode(reply);
  const until = Date.now() + 180000;
  const packet = await boxReceipt(invite, code, reply, until);
  box = packet.split('.')[3];
  const check = { code, via: 'RELAY' };
  const approve = { code, consent: 'MY_PERSONAL_IPHONE' };
  return { ...f, apple, user, requests, invite, reply, check, approve, sub, box, packet, until };
}
test('public receipt lookup is bound to the desktop, not the digits alone, and verification never grants delivery', async (t) => {
  const f = await relayFixture(t);
  const { apple, user, requests, invite, reply, check, approve, sub, box, packet, until } = f;
  const token = await takeReceiptToken(invite, check.code);
  const slot = createHash('sha256').update(token).digest('hex');
  assert.equal(packet, 'r1.' + slot + '.' + until + '.' + box);
  assert.match(box, /^[\w-]{5584}$/);
  for (const hidden of [
    token,
    invite,
    reply,
    check.code,
    user.humanSessionId,
    sub.endpoint,
    sub.keys.p256dh,
    sub.keys.auth,
  ])
    assert.ok(!packet.includes(hidden));
  const second = await boxReceipt(invite, check.code, reply, until);
  assert.notEqual(second, packet);
  assert.equal(await openReceiptBox(invite, check.code, box), reply);
  const other = { ...user, humanSessionId: 'isolated' };
  assert.deepEqual(await apple.verify(check, other), { status: 'EXPIRED' });
  const otherInvite = apple.invite(other).invite;
  await assert.rejects(openReceiptBox(otherInvite, check.code, box));
  await assert.rejects(apple.verify({ ...check, consent: approve.consent }, user));
  await assert.rejects(apple.verify({ ...check, code: await shortCode(invite) }, user));
  assert.throws(() => apple.enroll(approve, user));
  assert.equal(requests.length, 0);
  assert.deepEqual(await apple.verify(check, user), { status: 'MATCH' });
  assert.equal(apple.state(user).state, 'WAITING');
  assert.deepEqual(await apple.verify(check, user), { status: 'MATCH' });
  assert.deepEqual(await apple.verify({ reply }, user), { status: 'MATCH' });
  assert.throws(() => apple.preview(notice, user));
  assert.throws(() => apple.enroll({ code: check.code }, user));
  assert.throws(() => apple.enroll(approve, other));
  const original = await shortCode(invite);
  assert.throws(() => apple.exchange.claim(original, randomBytes(32).toString('hex')));
  assert.equal(apple.enroll(approve, user).state, 'PAIRED');
  assert.throws(() => apple.enroll(approve, user));
  assert.deepEqual(await apple.verify(check, user), { status: 'EXPIRED' });
  assert.equal(requests.length, 1);
  const { url, init } = requests[0];
  assert.equal(url, receiptOrigin + '/v1/take');
  assert.equal(init.body, 'r1.' + token);
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.referrerPolicy, 'no-referrer');
  assert.equal(init.cache, 'no-store');
  assert.deepEqual(Object.keys(init.headers), ['Content-Type']);
});
test('private receipts and direct scans work without contacting a relay, including an unavailable peer', async (t) => {
  const { apple, user, requests, invite, reply, check, approve } = await relayFixture(t);
  assert.deepEqual(await apple.verify({ reply }, user), { status: 'MATCH' });
  assert.throws(() => apple.enroll(approve, user));
  assert.deepEqual(await apple.verify({ ...check, via: 'DIRECT' }, user), { status: 'MISMATCH' });
  const peer = randomBytes(32).toString('hex');
  apple.exchange.claim(await shortCode(invite), peer);
  assert.deepEqual(await apple.verify(check, user), { status: 'MISMATCH' });
  apple.exchange.deposit(reply, peer);
  assert.deepEqual(await apple.verify({ ...check, via: 'DIRECT' }, user), { status: 'MATCH' });
  assert.equal(apple.enroll(approve, user).state, 'PAIRED');
  assert.equal(requests.length, 0);
});
test('untrusted or unavailable delivery cannot unlock a receipt, while the original QR remains valid', async (t) => {
  for (const respond of [
    (b) => new Response(b.slice(0, -1) + (b.endsWith('a') ? 'b' : 'a')),
    (b) => new Response(b.slice(1)),
    (b) => new Response(b + 'x'),
    (b) => new Response(b, { headers: { 'content-type': 'text/html' } }),
    () => new Response(null, { status: 502 }),
    () => new Response(null, { status: 302, headers: { Location: 'https://example.invalid/' } }),
    () => {
      throw Error('Offline');
    },
  ]) {
    const { apple, user, requests, check, approve, reply } = await relayFixture(t, respond);
    assert.deepEqual(await apple.verify(check, user), { status: 'UNAVAILABLE' });
    assert.throws(() => apple.enroll(approve, user));
    assert.equal(apple.state(user).state, 'WAITING');
    assert.deepEqual(await apple.verify({ reply }, user), { status: 'MATCH' });
    assert.equal(apple.enroll({ reply, consent: approve.consent }, user).state, 'PAIRED');
    assert.equal(requests.length, 1);
  }
});
test('three missed lookups close the original lease without granting any new authority', async (t) => {
  const { apple, user, requests, check, approve } = await relayFixture(
    t,
    () => new Response(null, { status: 404 }),
  );
  for (const status of ['MISMATCH', 'MISMATCH', 'EXPIRED', 'EXPIRED'])
    assert.deepEqual(await apple.verify(check, user), { status });
  assert.equal(requests.length, 3);
  assert.throws(() => apple.enroll(approve, user));
  assert.equal(apple.state(user).state, 'OFF');
});
test('receipt completion cannot survive revocation, expiry or a new desktop invitation', async (t) => {
  for (const action of ['revoke', 'expiry', 'logout', 'replace']) {
    const incoming = Promise.withResolvers();
    const release = Promise.withResolvers();
    const f = await relayFixture(t, async (box) => {
      incoming.resolve();
      await release.promise;
      return new Response(box);
    });
    const { apple, user, check, approve, requests } = f;
    const waiting = apple.verify(check, user);
    await incoming.promise;
    assert.deepEqual(await apple.verify(check, user), { status: 'BUSY' });
    if (action === 'expiry') f.advance(300001);
    else if (action === 'logout') f.client.abort();
    else {
      apple.revoke(user);
      if (action === 'replace') apple.invite(user);
    }
    release.resolve();
    assert.deepEqual(await waiting, { status: 'EXPIRED' });
    assert.throws(() => apple.enroll(approve, user));
    assert.equal(requests.length, 1);
  }
});
