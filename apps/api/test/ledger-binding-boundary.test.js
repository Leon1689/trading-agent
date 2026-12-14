import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';

async function fixture(t, replaceBindings) {
  const home = mkdtempSync(join(tmpdir(), 'ledger-binding-boundary-'));
  const runtime = await createStandaloneRuntime({
    home,
    config: {
      scheduler: { enabled: false },
      providers: {
        mode: 'synthetic',
        ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1'] },
      },
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.ledger.change({
    action: 'savePosition',
    revision: 0,
    data: {
      symbol: 'TEST',
      shares: 100,
      nominalCost: 5000.01,
      openingNetPremium: 100,
      asOf: '2026-12-08',
    },
  });
  const ports = createApiPorts(runtime);
  if (replaceBindings) ports.ledgerBindings = replaceBindings;
  const origin = 'http://127.0.0.1:3100';
  const token = 'synthetic-ledger-boundary-launch-token';
  const app = createTradingApi({ ports, security: { origin, launchToken: token } });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await raw('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const get = (path) => raw(path, { headers: { cookie } });
  const post = (path, body) =>
    raw(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(body),
    });
  return { runtime, get, post };
}
const bindInput = {
  symbol: 'TEST',
  accountId: 'DU1',
  currency: 'USD',
  ledgerRevision: 1,
  expectedBindingRevision: 0,
};

test('HTTP rejects mismatched persistent binding identities on list, bind and unbind without changing ledger or records', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.post('/api/human/ledger-bindings', bindInput)).status, 200);
  const original = f.runtime.service.store.require('ledgerAccountBinding', 'TEST');
  f.runtime.service.store.put(
    'ledgerAccountBinding',
    'TEST',
    { ...original, symbol: 'OTHER', privateMetadata: 'synthetic-private-marker' },
    original.revision,
  );
  const corrupted = f.runtime.service.store.require('ledgerAccountBinding', 'TEST');
  const ledger = f.runtime.ledger.read();
  for (const request of [
    () => f.get('/api/ledger-bindings'),
    () =>
      f.post('/api/human/ledger-bindings', {
        ...bindInput,
        expectedBindingRevision: corrupted.revision,
      }),
    () =>
      f.post('/api/human/ledger-bindings/TEST/unbind', {
        ledgerRevision: 1,
        expectedBindingRevision: corrupted.revision,
      }),
  ]) {
    const response = await request();
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.error.code, 'BINDING_INVALID');
    assert.match(body.traceId, /^[\da-f-]{36}$/i);
    assert.doesNotMatch(JSON.stringify(body), /synthetic-private-marker|OTHER|ZodError/);
  }
  assert.deepEqual(f.runtime.service.store.require('ledgerAccountBinding', 'TEST'), corrupted);
  assert.deepEqual(f.runtime.ledger.read(), ledger);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
});

test('HTTP response contracts reject impossible, duplicate or extra binding data and keep schema details private', async (t) => {
  const row = {
    symbol: 'TEST',
    shares: '100',
    nominalCost: '5000.01',
    netPremium: '100',
    positionKnown: true,
    bindingRevision: 1,
    status: 'BOUND',
    binding: {
      accountId: 'DU1',
      currency: 'USD',
      ledgerRevision: 1,
      bindingRevision: 1,
      authority: 'HUMAN_UI',
    },
  };
  const report = { ledgerRevision: 1, allowedAccountIds: ['DU1'], rows: [row] };
  let returned = report;
  const f = await fixture(t, {
    list: () => returned,
    bind: () => returned,
    unbind: () => returned,
  });
  assert.equal((await f.get('/api/ledger-bindings')).status, 200);
  for (const invalid of [
    { ...report, privateMetadata: 'synthetic-private-marker' },
    { ...report, allowedAccountIds: ['DU1', 'DU1'] },
    { ...report, rows: [row, row] },
    ...[
      { shares: '-1' },
      { shares: null },
      { nominalCost: Infinity },
      { status: 'UNBOUND' },
      { status: 'STALE' },
      { bindingRevision: 2 },
      { binding: { ...row.binding, ledgerRevision: 2 } },
      { binding: { ...row.binding, privateMetadata: 'synthetic-private-marker' } },
    ].map((changes) => ({ ...report, rows: [{ ...row, ...changes }] })),
  ]) {
    returned = invalid;
    const response = await f.get('/api/ledger-bindings');
    assert.equal(response.status, 502);
    const body = await response.json();
    assert.equal(body.error.code, 'INVALID_RESPONSE');
    assert.doesNotMatch(
      JSON.stringify(body),
      /synthetic-private-marker|ZodError|Duplicate|inconsistent/,
    );
  }
  returned = { ...row, ledgerRevision: 1 };
  assert.equal((await f.post('/api/human/ledger-bindings', bindInput)).status, 200);
  returned = { ...returned, bindingRevision: 2 };
  assert.equal((await f.post('/api/human/ledger-bindings', bindInput)).status, 502);
  assert.equal(
    (
      await f.post('/api/human/ledger-bindings/TEST/unbind', {
        ledgerRevision: 1,
        expectedBindingRevision: 1,
      })
    ).status,
    502,
  );
  returned = { ...report, ledgerRevision: 2, rows: [{ ...row, status: 'STALE' }] };
  assert.equal((await f.get('/api/ledger-bindings')).status, 200);
  assert.equal(f.runtime.service.store.list('ledgerAccountBinding').length, 0);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  assert.equal(f.runtime.ledger.read().revision, 1);
});
