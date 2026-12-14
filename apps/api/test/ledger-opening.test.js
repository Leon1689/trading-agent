import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'opening-api-'));
  const runtime = await createStandaloneRuntime({ home });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.ledger.change({
    action: 'savePosition',
    revision: 0,
    data: {
      symbol: 'AAA',
      shares: 100,
      nominalCost: 10000,
      openingNetPremium: 500,
      asOf: '2026-12-08',
    },
  });
  const origin = 'http://127.0.0.1:3100';
  const token = 'opening-coverage-explicit-fixture-token';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await raw('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const write = (path, input, extra = {}) =>
    raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'content-type': 'application/json',
        'x-trading-csrf': csrf,
        ...extra,
      },
      body: JSON.stringify(input),
    });
  const input = {
    symbol: 'AAA',
    revision: 1,
    coverage: {
      throughDate: '2026-11-30',
      scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
      sourceRef: 'Human reviewed fixture',
    },
  };
  return { runtime, raw, write, input };
}
test('Hono coverage flow rejects absent CSRF, authority injection and missing review before ledger writes', async (t) => {
  const f = await fixture(t);
  const previewPath = '/api/human/ledger-opening/preview';
  const savePath = '/api/human/ledger-opening/save';
  assert.equal((await f.write(previewPath, f.input, { 'x-trading-csrf': '' })).status, 403);
  assert.equal((await f.write(previewPath, { ...f.input, actor: 'human' })).status, 400);
  const response = await f.write(previewPath, f.input);
  assert.equal(response.status, 200);
  const preview = (await response.json()).data;
  assert.equal(f.runtime.ledger.read().revision, 1);
  assert.equal((await f.write(savePath, { ...f.input, digest: preview.digest })).status, 400);
  const saved = await f.write(savePath, {
    ...f.input,
    digest: preview.digest,
    humanReviewed: true,
  });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).data.revision, 2);
  assert.equal(
    (await f.write(savePath, { ...f.input, digest: preview.digest, humanReviewed: true })).status,
    409,
  );
  assert.equal(f.runtime.service.store.list('order').length, 0);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
});
test('Hono returns a safe actionable validation error for overlap and never reveals stored source text', async (t) => {
  const f = await fixture(t);
  const response = await f.write('/api/human/ledger-opening/preview', {
    ...f.input,
    coverage: {
      ...f.input.coverage,
      throughDate: '2026-12-09',
      sourceRef: 'sensitive-fixture-reference',
    },
  });
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error.code, 'LEDGER_OPENING_BLOCKED');
  assert.match(body.error.message, /日期/);
  assert.doesNotMatch(JSON.stringify(body), /sensitive-fixture/);
  assert.equal(f.runtime.ledger.read().revision, 1);
});
