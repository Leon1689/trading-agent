import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDeploymentConfiguration } from '../../contracts/src/deployment-config.ts';
import { createPushover } from '../../infrastructure/src/pushover.ts';
import { pushMessage } from '../../contracts/src/notification-push.ts';
import {
  fixture,
  config,
  env,
  receiver,
  target,
  request,
  success,
  notice,
  content,
} from './notification-push-fixture.js';

test('notification settings opt in to only the fixed personal channel and reject shared credential references', () => {
  const validate = (input) => validateDeploymentConfiguration(input).success;
  assert(validate({}));
  assert(validate({ notificationDelivery: config }));
  for (const change of [
    { url: 'https://example.invalid' },
    { recipient: 'GROUP' },
    { apiKey: 'not accepted' },
    { enabled: 1 },
    { provider: 'arbitrary' },
    { automatic: true },
  ]) {
    assert.equal(validate({ notificationDelivery: { ...config, ...change } }), false);
  }
  for (const reference of Object.keys(env)) {
    assert.equal(validate({ providers: { fmp: { apiKeyEnv: reference } } }), false);
    assert.equal(validate({ pi: { apiKeyEnv: reference } }), false);
  }
});
test('disabled push never reads environment values and missing credentials cannot create a permit', (t) => {
  const noRead = new Proxy({}, { get: () => assert.fail('credential lookup') });
  for (const options of [
    { config: { ...config, enabled: false }, env: noRead },
    { env: {} },
    { env: { ...env, TRADING_AGENT_PUSHOVER_USER_KEY: 'bad' } },
    { env: { ...env, TRADING_AGENT_PUSHOVER_APP_TOKEN: env.TRADING_AGENT_PUSHOVER_USER_KEY } },
  ]) {
    const f = fixture(t, options);
    const state = options.config ? 'OFF' : 'MISSING_CREDENTIALS';
    assert.equal(f.app.channel(f.human).state, state);
    assert.deepEqual(f.preview(), { status: state, id: notice.id });
    assert.equal(f.calls.length, 0);
    assert.equal(f.store.events().length, 0);
  }
});
test('a human local review is side effect free, with no approval by the model or by a background task', async (t) => {
  const f = fixture(t);
  const approval = f.checked();
  assert.equal(Date.parse(approval.expiresAt) - f.now(), 60000);
  for (const patch of [
    { actor: 'agent' },
    { actor: 'system' },
    { humanSessionId: '' },
    { signal: undefined },
  ]) {
    const untrusted = { ...f.human, ...patch };
    assert.throws(() => f.app.preview(notice, untrusted), { code: 'PUSH_HUMAN_REQUIRED' });
    await assert.rejects(f.app.deliver(approval, untrusted), { code: 'PUSH_HUMAN_REQUIRED' });
  }
  assert.equal(f.calls.length, 0);
  assert.equal(f.store.events().length, 0);
});
test('notification review binds browser, revision, local process, item, time and explicit consent', async (t) => {
  const f = fixture(t);
  const permit = f.checked();
  f.store.put('notification', 'other', content, 0);
  for (const value of [
    { id: 'other' },
    { proof: 'a'.repeat(64) },
    { consent: true },
    { consent: undefined },
    { actor: 'human' },
    { revision: 2 },
    { expiresAt: new Date(f.now() + 120000).toISOString() },
    { message: 'substitution' },
  ]) {
    await assert.rejects(f.app.deliver({ ...permit, ...value }, f.human), {
      code: 'PUSH_REVIEW_EXPIRED',
    });
  }
  await assert.rejects(f.app.deliver(permit, { ...f.human, humanSessionId: 'second' }), {
    code: 'PUSH_REVIEW_EXPIRED',
  });
  await assert.rejects(f.other().deliver(permit, f.human), { code: 'PUSH_REVIEW_EXPIRED' });
  f.advance(60000);
  await assert.rejects(f.app.deliver(permit, f.human), { code: 'PUSH_REVIEW_EXPIRED' });
  assert.equal(f.calls.length, 0);
  assert.equal(f.store.events().length, 0);
});
test('only active unread notices are eligible and changed revisions invalidate old reviews', async (t) => {
  for (const patch of [
    { read: true },
    { archivedAt: new Date().toISOString() },
    { title: 'changed' },
  ]) {
    const f = fixture(t);
    const permit = f.checked();
    f.store.put('notification', notice.id, { ...content, ...patch }, 1);
    await assert.rejects(f.app.deliver(permit, f.human), { code: 'PUSH_REVIEW_EXPIRED' });
    assert.throws(() => f.preview(), { code: 'PUSH_REVIEW_EXPIRED' });
    assert.equal(
      f.app.preview({ ...notice, revision: 2 }, f.human).status,
      patch.title ? 'READY' : 'INELIGIBLE',
    );
    assert.equal(f.calls.length, 0);
  }
});
test('fixed validation and send requests never forward the notification, proof, session or financial details', async (t) => {
  const f = fixture(t);
  const permit = f.checked();
  const result = await f.app.deliver(permit, f.human);
  assert.deepEqual(result, {
    status: 'QUEUED',
    id: notice.id,
    noticeRevision: 1,
    startedAt: new Date(f.now()).toISOString(),
  });
  assert.deepEqual(
    f.calls.map((item) => item.url),
    [receiver, target],
  );
  for (const { url, init } of f.calls) {
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.referrerPolicy, 'no-referrer');
    const fields = new URLSearchParams(init.body);
    assert.deepEqual(
      [...fields],
      [
        ['token', env.TRADING_AGENT_PUSHOVER_APP_TOKEN],
        ['user', env.TRADING_AGENT_PUSHOVER_USER_KEY],
        ...(url === target
          ? [
              ['message', pushMessage],
              ['priority', '-1'],
            ]
          : []),
      ],
    );
    for (const forbidden of [
      notice.id,
      content.title,
      content.message,
      permit.proof,
      f.human.humanSessionId,
    ])
      assert(!init.body.includes(forbidden));
  }
  const audit = JSON.stringify([result, f.store.list('notificationPush'), f.store.events()]);
  for (const privateData of [
    ...Object.values(env),
    permit.proof,
    content.title,
    content.message,
    request,
    f.human.humanSessionId,
  ])
    assert(!audit.includes(privateData));
  assert.equal(f.store.events().length, 2);
  assert.equal(f.store.require('notification', notice.id).read, false);
});
test('concurrent attempts and replay after database reopen are refused once the attempt is reserved', async (t) => {
  const pending = Promise.withResolvers();
  const f = fixture(t, { send: (url) => (url === receiver ? pending.promise : success(url)) });
  const permit = f.checked();
  const once = f.app.deliver(permit, f.human);
  assert.equal(f.preview().status, 'PENDING');
  await assert.rejects(f.app.deliver(permit, f.human), { code: 'PUSH_BUSY' });
  assert.equal(f.other().preview(notice, f.human).result.status, 'UNKNOWN');
  pending.resolve(success(receiver));
  const result = await once;
  await assert.rejects(f.app.deliver(permit, f.human), { code: 'PUSH_REVIEW_EXPIRED' });
  const app = f.reopen();
  assert.deepEqual(app.preview(notice, f.human), { status: 'RECORDED', result });
  await assert.rejects(app.deliver(permit, f.human), { code: 'PUSH_REVIEW_EXPIRED' });
  assert.equal(f.calls.length, 2);
});
test('revocation, a new notice revision or expiry during validation prevent the message request', async (t) => {
  for (const mode of ['logout', 'revision', 'expired']) {
    const validating = Promise.withResolvers();
    const f = fixture(t, { send: () => validating.promise });
    const sending = f.app.deliver(f.checked(), f.human);
    if (mode === 'logout') f.client.abort();
    else if (mode === 'revision')
      f.store.put('notification', notice.id, { ...content, read: true }, 1);
    else f.advance(60001);
    validating.resolve(success(receiver));
    assert.equal((await sending).status, 'CANCELLED');
    assert.deepEqual(
      f.calls.map((q) => q.url),
      [receiver],
    );
    assert.equal(f.store.require('notificationPush', notice.id).status, 'CANCELLED');
  }
});
test('failed or ambiguous recipient checks never send any notification', async (t) => {
  for (const res of [
    () => Response.json({ status: 1, request }),
    () => Response.json({ status: 1, request, devices: [] }),
    () => Response.json({ status: 1, request, group: true, devices: ['phone'] }),
    () => Response.json({ status: 1, request, devices: ['bad device'] }),
    () => Response.json({ status: 0, errors: ['secret'] }),
    () => Response.redirect('https://example.invalid/'),
    () => {
      throw Error('private');
    },
  ]) {
    const f = fixture(t, { send: res });
    assert.equal((await f.app.deliver(f.checked(), f.human)).status, 'RECIPIENT_UNVERIFIED');
    assert.deepEqual(
      f.calls.map((q) => q.url),
      [receiver],
    );
  }
});
test('only successful JSON receipts are marked queued, invalid or missing evidence stays unknown', async (t) => {
  for (const [outcome, res] of [
    ['REJECTED', () => Response.json({ status: 0, errors: ['private'] }, { status: 429 })],
    ['UNKNOWN', () => Response.json({ status: 1, request }, { status: 500 })],
    ['UNKNOWN', () => Response.json({ status: 1 })],
    ['UNKNOWN', () => Response.json({ status: 1, request, errors: ['contradictory'] })],
    [
      'UNKNOWN',
      () =>
        new Response('{"status":1,"status":0}', {
          headers: { 'content-type': 'application/json' },
        }),
    ],
    [
      'UNKNOWN',
      () =>
        new Response(new Uint8Array([255]), { headers: { 'content-type': 'application/json' } }),
    ],
    ['UNKNOWN', () => Response.json({ request, status: 1, detail: 'a'.repeat(16400) })],
    [
      'UNKNOWN',
      () => Response.json({ status: 1, request }, { headers: { 'content-length': '16400' } }),
    ],
    ['UNKNOWN', () => new Response('no')],
    [
      'UNKNOWN',
      () => {
        throw Error('private');
      },
    ],
  ]) {
    const f = fixture(t, { send: (url) => (url === receiver ? success(url) : res()) });
    const permit = f.checked();
    assert.equal((await f.app.deliver(permit, f.human)).status, outcome);
    assert.equal(f.preview().result.status, outcome);
    await assert.rejects(f.app.deliver(permit, f.human));
    assert.equal(f.calls.length, 2);
  }
});
test('lost response after dispatch is not retried, even if a late acceptance appears', async (t) => {
  const started = Promise.withResolvers();
  const late = Promise.withResolvers();
  const f = fixture(t, {
    send: (url) => {
      if (url === receiver) return success(url);
      started.resolve();
      return late.promise;
    },
  });
  const submit = f.app.deliver(f.checked(), f.human);
  await started.promise;
  f.client.abort();
  assert.equal((await submit).status, 'UNKNOWN');
  late.resolve(success(target));
  await new Promise((resolve) => setImmediate(resolve));
  const restarted = f.reopen();
  assert.equal(
    restarted.preview(notice, { ...f.human, signal: new AbortController().signal }).result.status,
    'UNKNOWN',
  );
  assert.equal(f.calls.length, 2);
});
test('push timeout bounds both an uncooperative transport and a response stream that never finishes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signal = new AbortController().signal;
  let cancelled = 0;
  for (const headers of [false, true]) {
    const api = createPushover(config, {
      env,
      fetchImpl: () =>
        headers
          ? new Response(
              new ReadableStream({
                cancel() {
                  cancelled++;
                },
              }),
              { headers: { 'content-type': 'application/json' } },
            )
          : new Promise(() => {}),
    });
    const reading = api.send(signal);
    await new Promise((r) => setImmediate(r));
    t.mock.timers.tick(10_000);
    assert.equal(await reading, 'UNKNOWN');
  }
  assert.equal(cancelled, 1);
});
test('failed reservation audit prevents network access and rolls back the claim', async (t) => {
  const f = fixture(t);
  f.store.append = () => {
    throw Error('audit failed');
  };
  await assert.rejects(f.app.deliver(f.checked(), f.human), /audit failed/);
  assert.equal(f.store.get('notificationPush', notice.id), null);
  assert.equal(f.calls.length, 0);
});
test('failed receipt audit preserves the durable pending claim and disallows another attempt', async (t) => {
  const f = fixture(t);
  const append = f.store.append.bind(f.store);
  f.store.append = (r) =>
    r.status === 'PENDING'
      ? append(r)
      : (() => {
          throw Error('receipt failed');
        })();
  const permit = f.checked();
  await assert.rejects(f.app.deliver(permit, f.human), /receipt failed/);
  assert.equal(f.store.require('notificationPush', notice.id).status, 'PENDING');
  assert.equal(f.preview().result.status, 'UNKNOWN');
  await assert.rejects(f.app.deliver(permit, f.human));
  assert.equal(f.calls.length, 2);
});
test('malformed persisted delivery states cannot silently enable another push', (t) => {
  const f = fixture(t);
  f.store.put(
    'notificationPush',
    notice.id,
    {
      status: 'QUEUED',
      attempt: request,
      startedAt: new Date(f.now()).toISOString(),
      noticeRevision: 1,
    },
    0,
  );
  assert.throws(() => f.preview(), { code: 'PUSH_RECORD_INVALID' });
  assert.equal(f.calls.length, 0);
});
