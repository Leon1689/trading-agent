import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { calendar, declaration } from '../../../packages/trading/test/earnings-calendar-fixture.js';
import { TaskResultSchema } from '../../../packages/contracts/src/trading-tasks.ts';
const at = Date.parse('2026-11-12T13:00:00Z');
const endpoint = '/api/tasks/research_market';
const body = (id, allowedScopes = ['market', 'files'], query = calendar) => ({
  allowedScopes,
  input: { question: 'Calendar', calendar: query, calendarFile: true, fileIds: [id] },
});
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'earnings-source-'));
  const clock = at;
  const calls = [];
  const runtime = await createStandaloneRuntime({
    home,
    now: () => clock,
    config: { scheduler: { enabled: false } },
    runner: async () => assert.fail('No model'),
  });
  runtime.service.providers.request = async (name, input) => {
    calls.push({ name, input });
    throw Error('Calendar file must not contact any provider');
  };
  runtime.service.execute = runtime.service.compatibility.execute = () =>
    assert.fail('No legacy dispatcher');
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: {
      origin,
      launchToken: 'synthetic-earnings-source-test-token-only',
      now: () => at,
    },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const auth = await raw('/auth?token=synthetic-earnings-source-test-token-only');
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const session = await raw('/api/session', { headers: { cookie } });
  const csrf = (await session.json()).data.csrfToken;
  const write = (path, input, extra = {}) =>
    raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'x-trading-csrf': csrf,
        'content-type': 'application/json',
        ...extra,
      },
      body: JSON.stringify(input),
    });
  const data = async (response) => {
    assert(response.ok, await response.clone().text());
    return (await response.json()).data;
  };
  return {
    upload: async (value) =>
      data(
        await write('/api/files', {
          name: 'events.json',
          mimeType: 'application/json',
          content: JSON.stringify(value),
        }),
      ),
    send: async (payload, headers) => write(endpoint, payload, headers),
    raw,
    calls,
    data,
    store: runtime.service.store,
  };
}

test('earnings file Hono reads an explicitly imported complete range without a market provider, raw file content or write effects', async (t) => {
  const f = await fixture(t);
  const imported = await f.upload(declaration());
  const b = body(imported.id);
  assert.equal((await f.send(b, { 'x-trading-csrf': 'wrong' })).status, 403);
  for (const scopes of [[], ['files'], ['market'], ['files', 'compute', 'broker']]) {
    const blocked = await f.data(await f.send(body(imported.id, scopes)));
    assert.equal(blocked.status, 'BLOCKED');
    assert.equal(blocked.data, null);
  }
  const r = TaskResultSchema.parse(await f.data(await f.send(b)));
  assert.equal(r.data.calendarView.items[0].timing.instant, '2026-11-05T21:30:00.000Z');
  assert.equal(r.data.calendarView.declaration.fileId, imported.id);
  assert.equal(r.data.calendar, null);
  assert.deepEqual(r.data.documents, []);
  assert.deepEqual(r.effects, []);
  assert.equal(r.submitted, false);
  const non = await f.data(
    await f.send(body(imported.id, undefined, { ...calendar, symbols: ['BBB'] })),
  );
  assert.equal(non.data.calendarView.status, 'NO_EVENTS_IN_DECLARED_RANGE');
  for (const patch of [
    { calendar: { ...calendar, symbols: ['OTHER'] } },
    { fileIds: [imported.id, imported.id] },
    { fileIds: ['absent'] },
    { symbols: ['AAA'] },
    { securityReview: true },
    { saveReport: { name: 'bad.md', content: 'not written' } },
  ]) {
    const res = await f.send({ ...b, input: { ...b.input, ...patch } });
    if (!res.ok) {
      assert.equal(res.status, 400);
      continue;
    }
    const result = await f.data(res);
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.data, null);
    assert.deepEqual(result.effects, []);
  }
  assert.equal(f.store.list('file').length, 1);
  assert.equal(f.store.list('tradeIntent').length, 0);
  assert.equal(f.calls.length, 0);
});
