import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { startServer } from '../server.js';
async function setup(t, config) {
  const home = mkdtempSync(join(tmpdir(), 'pi-http-'));
  const app = await startServer({ home, port: 0, config });
  t.after(async () => {
    await app.close();
    rmSync(home, { recursive: true, force: true });
  });
  const login = await fetch(app.url, { redirect: 'manual' });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  return {
    ...app,
    cookie,
    post: async (operation, args = {}) =>
      fetch(app.origin + '/api/operations', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json', 'x-pi-trader': '1' },
        body: JSON.stringify({ operation, args }),
      }),
  };
}
const price = {
  model: 'BLACK_SCHOLES',
  right: 'CALL',
  spot: 100,
  strike: 100,
  timeYears: 30 / 365,
  rate: 0.05,
  dividendYield: 0,
  volatility: 0.2,
};
test('standalone application boots without Harness and authenticates every private API', async (t) => {
  const a = await setup(t);
  assert.equal((await fetch(a.origin + '/api/bootstrap')).status, 401);
  const response = await fetch(a.origin + '/api/bootstrap', { headers: { cookie: a.cookie } });
  const data = (await response.json()).data;
  assert.equal(data.runtime.framework, 'pi-coding-agent');
  assert.equal(data.runtime.harnessRequired, false);
  assert.equal(data.runtime.standalone, true);
  assert.equal(data.capabilities.brokerAccess, 'READ_ONLY');
  assert.ok(data.catalog.some((x) => x.operation === 'conditions.create'));
  assert.equal(JSON.stringify(data).includes('launchToken'), false);
  const out = await (await a.post('quant.price', price)).json();
  assert.equal(out.ok, true);
  assert.ok(Math.abs(out.data.price - 2.4933768194) < 1e-8);
  assert.equal(out.data.orderSubmissionEnabled, false);
});
test('Host, Origin, request shape and JSON custom header prevent cross-site or promoted calls', async (t) => {
  const a = await setup(t);
  const hostileHost = await new Promise((resolve, reject) => {
    const req = http.get(
      a.origin + '/api/bootstrap',
      { headers: { cookie: a.cookie, host: 'attacker.example' } },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      },
    );
    req.on('error', reject);
  });
  assert.equal(hostileHost, 403);
  assert.equal(
    (
      await fetch(a.origin + '/api/operations', {
        method: 'POST',
        headers: {
          cookie: a.cookie,
          origin: 'https://attacker.example',
          'content-type': 'application/json',
          'x-pi-trader': '1',
        },
        body: JSON.stringify({ operation: 'quant.price', args: price }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(a.origin + '/api/operations', {
        method: 'POST',
        headers: { cookie: a.cookie, 'content-type': 'application/json' },
        body: '{}',
      })
    ).status,
    403,
  );
  const response = await fetch(a.origin + '/api/operations', {
    method: 'POST',
    headers: { cookie: a.cookie, 'content-type': 'application/json', 'x-pi-trader': '1' },
    body: JSON.stringify({ operation: 'quant.price', args: price, actor: 'model' }),
  });
  assert.equal(response.status, 400);
});
test('actual streamed request exceeding the byte limit gets 413 before all bytes are buffered', async (t) => {
  const a = await setup(t, { limits: { requestBytes: 128 } });
  const result = await new Promise((resolve, reject) => {
    const req = http.request(
      a.origin + '/api/operations',
      {
        method: 'POST',
        headers: {
          cookie: a.cookie,
          'content-type': 'application/json',
          'x-pi-trader': '1',
          'transfer-encoding': 'chunked',
        },
      },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode, body }));
      },
    );
    req.on('error', reject);
    req.write('{"operation":"');
    req.write('x'.repeat(256));
    req.end('"}');
  });
  assert.equal(result.status, 413);
  assert.equal(JSON.parse(result.body).error.code, 'BODY_TOO_LARGE');
});
test('legacy ledger runs behind native authentication and deterministic work does not change it', async (t) => {
  const a = await setup(t);
  const before = await (
    await fetch(a.origin + '/api/ledger', { headers: { cookie: a.cookie } })
  ).json();
  await a.post('quant.price', price);
  const after = await (
    await fetch(a.origin + '/api/ledger', { headers: { cookie: a.cookie } })
  ).json();
  assert.deepEqual(after, before);
  assert.equal(after.revision, 0);
});
test('local share is an escaped immutable snapshot, revocable and separate from account APIs', async (t) => {
  const a = await setup(t);
  const file = (
    await (
      await a.post('report.save', {
        name: 'unsafe.md',
        content: '<script>alert(1)</script> synthetic',
      })
    ).json()
  ).data;
  const share = (
    await (
      await a.post('share.create', { sourceType: 'file', sourceId: file.id, expiresInHours: 1 })
    ).json()
  ).data;
  const visible = await fetch(a.origin + share.urlPath);
  assert.equal(visible.status, 200);
  const html = await visible.text();
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
  const revoke = await a.post('share.revoke', { id: share.id, revision: share.revision });
  assert.equal(revoke.status, 200);
  assert.equal((await fetch(a.origin + share.urlPath)).status, 404);
  assert.equal((await fetch(a.origin + '/api/ledger')).status, 401);
});
test('logout invalidates the active cookie without deleting local records', async (t) => {
  const a = await setup(t);
  await a.post('report.save', { name: 'kept.md', content: 'retained synthetic report' });
  const r = await fetch(a.origin + '/api/logout', {
    method: 'POST',
    headers: { cookie: a.cookie, 'content-type': 'application/json', 'x-pi-trader': '1' },
    body: '{}',
  });
  assert.equal(r.status, 200);
  assert.equal(
    (await fetch(a.origin + '/api/bootstrap', { headers: { cookie: a.cookie } })).status,
    401,
  );
  assert.equal(a.runtime.service.store.list('file').length, 1);
});
test('every transitive browser module is served as authenticated JavaScript', async (t) => {
  const a = await setup(t);
  const pending = ['/app.js'];
  const seen = new Set();
  while (pending.length) {
    const path = pending.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    const response = await fetch(a.origin + path, { headers: { cookie: a.cookie } });
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get('content-type'), /javascript/, path);
    const source = await response.text();
    for (const match of source.matchAll(/from\s*['"](\.\/[^'"]+\.js)['"]/g))
      pending.push(new URL(match[1], a.origin + path).pathname);
  }
  assert(seen.has('/investment-plans.js'));
  assert(seen.has('/desktop-notifications.js'));
});

test('authenticated legacy cash writes reject omitted and null amounts without changing ledger history', async (t) => {
  const a = await setup(t, { scheduler: { enabled: false } });
  const row = {
    id: 'explicit-cash',
    symbol: 'TEST',
    strategy: 'CC',
    status: 'closed',
    contracts: 3,
    openPremium: '12.34',
    date: '2026-12-11',
  };
  const before = a.runtime.ledger.view();
  for (const data of [
    row,
    { ...row, buybackCost: null, fees: '0' },
    { ...row, buybackCost: '0' },
  ]) {
    const response = await fetch(a.origin + '/api/ledger', {
      method: 'POST',
      headers: { cookie: a.cookie, 'content-type': 'application/json', 'x-pi-trader': '1' },
      body: JSON.stringify({ action: 'saveTrade', revision: 0, data }),
    });
    assert.equal(response.status, 400);
    assert.deepEqual(a.runtime.ledger.view(), before);
  }
  const response = await fetch(a.origin + '/api/ledger', {
    method: 'POST',
    headers: { cookie: a.cookie, 'content-type': 'application/json', 'x-pi-trader': '1' },
    body: JSON.stringify({
      action: 'saveTrade',
      revision: 0,
      data: { ...row, buybackCost: '0', fees: '0.34' },
    }),
  });
  assert.equal(response.status, 200);
  assert.equal(a.runtime.ledger.view().rows[0].netPremium, 12);
  assert.equal(a.runtime.service.store.list('tradeIntent').length, 0);
});
