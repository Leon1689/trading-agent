import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'correction-api-'));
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
    reason: 'Explicit correction',
    sourceRef: 'Synthetic source',
    correction: {
      kind: 'POSITION',
      shares: 100,
      nominalCostCents: 1000001,
      openingNetCents: 50000,
      asOf: '2026-12-08',
      note: '',
    },
  };
  return { runtime, raw, write, input };
}
test('human-only correction routes enforce cookie, Origin, CSRF, ledger permission and frozen preview', async (t) => {
  const f = await fixture(t);
  const previewPath = '/api/human/ledger-corrections/preview';
  const savePath = '/api/human/ledger-corrections/save';
  const body = { input: f.input, allowedScopes: ['ledger'] };
  assert.equal((await f.raw(previewPath, { method: 'POST' })).status, 401);
  assert.equal((await f.write(previewPath, body, { 'x-trading-csrf': '' })).status, 403);
  assert.equal(
    (await f.write(previewPath, body, { origin: 'http://untrusted.example' })).status,
    403,
  );
  assert.equal((await f.write(previewPath, { ...body, allowedScopes: [] })).status, 403);
  assert.equal((await f.write(previewPath, { ...body, actor: 'human' })).status, 400);
  const response = await f.write(previewPath, body);
  assert.equal(response.status, 200);
  const preview = (await response.json()).data;
  assert.equal(f.runtime.ledger.read().revision, 1);
  const saved = { ...body, input: { ...f.input, digest: preview.digest, humanReviewed: true } };
  assert.equal(
    (await f.write(savePath, { ...saved, input: { ...saved.input, humanReviewed: false } })).status,
    400,
  );
  assert.equal((await f.write(savePath, saved)).status, 200);
  assert.equal((await f.write(savePath, saved)).status, 409);
  assert.equal(f.runtime.ledger.read().positions.AAA.nominalCostCents, 1000001);
  assert.equal(f.runtime.service.store.list('order').length, 0);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
});
test('context and errors stay scoped and safe; unknown contracts and sensitive source fields are never reflected in failures', async (t) => {
  const f = await fixture(t);
  const url = '/api/human/ledger-corrections/context';
  assert.equal((await f.write(url, { input: { symbol: 'AAA' }, allowedScopes: [] })).status, 403);
  const response = await f.write(url, { input: { symbol: 'AAA' }, allowedScopes: ['ledger'] });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.position.nominalCostCents, 1000000);
  const failed = await f.write('/api/human/ledger-corrections/preview', {
    input: {
      ...f.input,
      sourceRef: 'sensitive fixture text',
      correction: { ...f.input.correction, shares: 0 },
    },
    allowedScopes: ['ledger'],
  });
  assert.equal(failed.status, 400);
  assert.doesNotMatch(await failed.text(), /sensitive fixture/);
  assert.equal(f.runtime.ledger.read().revision, 1);
});

test('human correction persists the authenticated HTTP origin before later projection; forged context and stale saves cannot create new facts', async (t) => {
  const f = await fixture(t);
  const body = { input: f.input, allowedScopes: ['ledger'] };
  const preview = (await (await f.write('/api/human/ledger-corrections/preview', body)).json())
    .data;
  const saved = { ...body, input: { ...f.input, digest: preview.digest, humanReviewed: true } };
  assert.equal(
    (
      await f.write('/api/human/ledger-corrections/save', {
        ...saved,
        origin: { traceId: 'FORGED' },
      })
    ).status,
    400,
  );
  const response = await f.write('/api/human/ledger-corrections/save', saved, {
    'x-trading-trace-id': 'FORGED',
    'x-trading-request-id': 'FORGED',
  });
  assert.equal(response.status, 200);
  const traceId = response.headers.get('x-trading-trace-id');
  const taskId = response.headers.get('x-trading-request-id');
  const source = f.runtime.ledger.readEvents()[1];
  assert.deepEqual(source.origin.correlation, { traceId, taskId });
  assert.deepEqual(source.origin.request, { traceId, taskId });
  assert.deepEqual(source.origin.accounts, []);
  assert.equal(source.origin.accountScope, 'NONE');
  assert.notEqual(traceId, 'FORGED');
  assert.equal((await f.write('/api/human/ledger-corrections/save', saved)).status, 409);
  assert.equal(f.runtime.ledger.read().revision, 2);
  assert.equal(f.runtime.ledgerEvents.flush().projected, 2);
  assert.equal(f.runtime.ledgerEvents.flush().projected, 0);
  const events = f.runtime.service.businessEvents.read({ allowedScopes: ['ledger'] }).events;
  assert.equal(events[1].taskId, taskId);
  assert.equal(events[1].payload.traceId, traceId);
  assert.equal(events[1].payload.correction.previewDigest, preview.digest);
  assert.equal(f.runtime.service.store.list('order').length, 0);
});

test('human reversal routes bind original event and digest, require ledger scope and CSRF, and preserve source diagnostics', async (t) => {
  const f = await fixture(t);
  const allowedScopes = ['ledger'];
  const p = (
    await (
      await f.write('/api/human/ledger-corrections/preview', { input: f.input, allowedScopes })
    ).json()
  ).data;
  await f.write('/api/human/ledger-corrections/save', {
    input: { ...p.input, digest: p.digest, humanReviewed: true },
    allowedScopes,
  });
  const root = '/api/human/ledger-corrections/reversal';
  assert.equal((await f.raw(root + '/context', { method: 'POST' })).status, 401);
  assert.equal(
    (await f.write(root + '/context', { input: { symbol: 'AAA' }, allowedScopes: [] })).status,
    403,
  );
  const context = (
    await (await f.write(root + '/context', { input: { symbol: 'AAA' }, allowedScopes })).json()
  ).data;
  const input = {
    symbol: 'AAA',
    revision: context.revision,
    sourceEventId: context.candidate.eventId,
    reason: 'Restore original transcription',
    sourceRef: 'Synthetic recheck',
  };
  assert.equal(
    (await f.write(root + '/preview', { input, allowedScopes }, { 'x-trading-csrf': '' })).status,
    403,
  );
  assert.equal(
    (await f.write(root + '/preview', { input, allowedScopes, actor: 'human' })).status,
    400,
  );
  const preview = (await (await f.write(root + '/preview', { input, allowedScopes })).json()).data;
  assert.equal(preview.differences[0].before, 1000001);
  assert.equal(preview.differences[0].after, 1000000);
  const body = { input: { ...input, digest: preview.digest, humanReviewed: true }, allowedScopes };
  assert.equal(
    (await f.write(root + '/save', { ...body, input: { ...body.input, humanReviewed: false } }))
      .status,
    400,
  );
  const response = await f.write(root + '/save', body);
  assert.equal(response.status, 200);
  assert.equal(f.runtime.ledger.read().positions.AAA.nominalCostCents, 1000000);
  assert.equal((await f.write(root + '/save', body)).status, 409);
  const event = f.runtime.ledger.readEvents().at(-1);
  assert.equal(event.payload.correctionReversal.reversedEventId, context.candidate.eventId);
  assert.equal(event.origin.correlation.traceId, response.headers.get('x-trading-trace-id'));
  assert.equal(f.runtime.ledgerEvents.flush().projected, 3);
  assert.equal(
    f.runtime.service.businessEvents.read({ allowedScopes: ['ledger'] }).events.at(-1).payload
      .correctionReversal.reversedEventId,
    context.candidate.eventId,
  );
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
});
