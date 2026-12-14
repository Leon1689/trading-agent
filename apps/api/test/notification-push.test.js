import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { createNotificationPushAdapter } from '../../../packages/infrastructure/src/notification-push.ts';
import {
  config,
  env,
  notice,
  content,
  consent,
  success,
  receiver,
  target,
} from '../../../packages/trading/test/notification-push-fixture.js';
const channel = '/api/inbox/push';
const preview = '/api/human/notification-push/preview';
const send = '/api/human/notification-push/send';
async function fixture(t, { enable = true, modify } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'manual-alert-'));
  const at = Date.parse('2026-12-10T11:00:00.000Z');
  const calls = [];
  const runtime = await createStandaloneRuntime({
    home,
    now: () => at,
    config: { scheduler: { enabled: false } },
    runner: async () => assert.fail('No model call'),
  });
  const store = runtime.service.store;
  store.put('notification', notice.id, content, 0);
  const service = createNotificationPushAdapter(store, () => at, config, {
    env,
    fetchImpl: async (url) => {
      calls.push(url);
      return success(url);
    },
  });
  const ports = { ...createApiPorts(runtime) };
  if (enable)
    ports.notificationPush = {
      channel: (context) => service.channel(context),
      preview: (input, context) => service.preview(input, context),
      deliver: (input, context) => service.deliver(input, context),
    };
  modify?.(ports);
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports,
    security: {
      origin,
      launchToken: 'synthetic-alert-fixture-only-key-253',
      now: () => at,
    },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  async function open() {
    const auth = await raw('/auth?token=synthetic-alert-fixture-only-key-253');
    const cookie = auth.headers.get('set-cookie').split(';')[0];
    const session = await raw('/api/session', { headers: { cookie } });
    const csrf = (await session.json()).data.csrfToken;
    const write = (path, input, extra = {}, method = 'POST') =>
      raw(path, {
        method,
        headers: {
          cookie,
          origin,
          'x-trading-csrf': csrf,
          'content-type': 'application/json',
          ...extra,
        },
        body: JSON.stringify(input),
      });

    return { write, get: (path) => raw(path, { headers: { cookie } }) };
  }
  const data = async (response) => {
    assert(response.ok, await response.clone().text());
    return (await response.json()).data;
  };
  const first = await open();
  return { ...first, raw, data, calls, store, open };
}

test('notification channel is disabled by default in the standalone runtime and does not expose secrets', async (t) => {
  const f = await fixture(t, { enable: false });
  assert.equal((await f.raw(channel)).status, 401);
  assert.deepEqual(await f.data(await f.get(channel)), {
    provider: 'PUSHOVER',
    mode: 'MANUAL_ONLY',
    state: 'OFF',
  });
  assert.deepEqual(await f.data(await f.write(preview, notice)), { id: notice.id, status: 'OFF' });
  const bootstrap = await f.data(await f.get('/api/bootstrap'));
  assert.equal(bootstrap.capabilities.notifications.externalDelivery, false);
  assert.equal(bootstrap.toolInventory.tradingTaskCount, 10);
  assert.doesNotMatch(JSON.stringify(bootstrap), /PUSHOVER_(USER|APP)|notification-push/);
  assert.equal(f.calls.length, 0);
});
test('notification delivery enforces origin, CSRF, strict input and an authenticated single-session review', async (t) => {
  const f = await fixture(t);
  const other = await f.open();
  assert.equal((await f.get(channel + '?secret=x')).status, 400);
  assert.equal((await f.raw(send, { method: 'POST' })).status, 401);
  assert.equal((await f.write(preview, notice, { origin: 'http://example.invalid' })).status, 403);
  assert.equal((await f.write(preview, notice, { 'x-trading-csrf': 'false' })).status, 403);
  for (const p of [
    { ...notice, actor: 'human' },
    { ...notice, recipient: 'someone' },
    { ...notice, sessionId: 'custom' },
    { ...notice, message: 'extra' },
  ]) {
    assert.equal((await f.write(preview, p)).status, 400);
  }
  const result = await f.data(await f.write(preview, notice));
  assert.equal(result.status, 'READY');
  const request = { ...result.permit, consent };
  assert.equal((await f.write(send, result.permit)).status, 400);
  assert.equal((await other.write(send, request)).status, 409);
  assert.equal((await f.write(send, { ...request, body: 'other' })).status, 400);
  assert.equal((await f.write(send, request, { origin: 'http://example.invalid' })).status, 403);
  assert.equal((await f.write(send, request, { 'x-trading-csrf': 'gone' })).status, 403);
  assert.equal((await f.write('/api/logout', {})).status, 200);
  assert.equal((await f.write(send, request)).status, 401);
  assert.equal(f.calls.length, 0);
  assert.equal(f.store.list('notificationPush').length, 0);
});
test('confirmed push returns a scoped receipt, replay stays blocked and no local read state or orders change', async (t) => {
  const f = await fixture(t);
  const a = await f.data(await f.write(preview, notice));
  const request = { ...a.permit, consent };
  const response = await f.write(send, request);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const result = await f.data(response);
  assert.equal(result.status, 'QUEUED');
  assert.equal(result.id, notice.id);
  assert.deepEqual(Object.keys(result).sort(), ['id', 'noticeRevision', 'startedAt', 'status']);
  assert.deepEqual(await f.data(await f.write(preview, notice)), { status: 'RECORDED', result });
  assert.equal((await f.write(send, request)).status, 409);
  assert.deepEqual(f.calls, [receiver, target]);
  assert.deepEqual(await f.data(await f.get('/api/inbox/notifications')), {
    items: [{ id: notice.id, read: false }],
  });
  assert.equal(f.store.list('tradeIntent').length, 0);
  assert.equal(f.store.list('approval').length, 0);
  for (const secret of [...Object.values(env), request.proof, content.message]) {
    assert(
      !JSON.stringify([result, f.store.list('notificationPush'), f.store.events()]).includes(
        secret,
      ),
    );
  }
});
test('read state changes after review block attempted delivery and an invalid projection is never exposed', async (t) => {
  const f = await fixture(t);
  const permit = (await f.data(await f.write(preview, notice))).permit;
  const read = await f.write('/api/inbox/' + notice.id + '/read', { revision: notice.revision });
  assert.equal(read.status, 200);
  assert.equal((await f.write(send, { ...permit, consent })).status, 409);
  assert.equal(f.calls.length, 0);
  const other = await fixture(t, {
    modify: (ports) => {
      ports.notificationPush.preview = () => ({
        status: 'READY',
        permit: { ...permit, id: 'other' },
      });
      ports.notificationPush.channel = () => ({
        provider: 'PUSHOVER',
        mode: 'MANUAL_ONLY',
        state: 'OFF',
        secret: 'do not serialize',
      });
      ports.notificationPush.deliver = () => ({
        status: 'QUEUED',
        noticeRevision: 2,
        id: notice.id,
        startedAt: new Date().toISOString(),
      });
    },
  });
  for (const response of [
    await other.get(channel),
    await other.write(preview, notice),
    await other.write(send, { ...permit, consent }),
  ]) {
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), /do not serialize|other|permit|proof/);
  }
  assert.equal(other.calls.length, 0);
});
