import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'personal-data-http-'));
  const runtime = await createStandaloneRuntime({
    home,
    config: { scheduler: { enabled: false } },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.store.put(
    'profile',
    'local',
    { displayName: 'Private fixture name', bio: 'Private fixture bio', mode: 'LOCAL_SINGLE_USER' },
    0,
  );
  runtime.ledger.change({
    action: 'savePosition',
    revision: 0,
    data: {
      symbol: 'TEST',
      shares: 100,
      nominalCost: 10000,
      openingNetPremium: 0,
      asOf: '2026-12-09',
    },
  });
  const before = runtime.ledger.read();
  const origin = 'http://127.0.0.1:3100';
  const token = 'personal-data-synthetic-fixture-token-32';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await raw('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const post = (path, body, headers = {}) =>
    raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'content-type': 'application/json',
        'x-trading-csrf': csrf,
        ...headers,
      },
      body: JSON.stringify(body),
    });
  return { runtime, before, raw, post, loginLink: '/auth?token=' + token };
}
test('personal field routes reject forged transport, protected categories and false confirmation without touching the ledger', async (t) => {
  const f = await fixture(t);
  const path = '/api/human/personal-data/preview';
  const input = { categories: ['PROFILE'], action: 'CLEAR', allowedScopes: [] };
  assert.equal((await f.raw(path, { method: 'POST' })).status, 401);
  assert.equal((await f.post(path, input, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await f.post(path, input, { 'x-trading-csrf': '' })).status, 403);
  assert.equal((await f.post(path, { ...input, categories: ['LEDGER'] })).status, 400);
  assert.equal((await f.post(path, { ...input, categories: ['PROFILE', 'PROFILE'] })).status, 400);
  assert.equal((await f.post(path, { ...input, categories: ['RESEARCH_MEMORY'] })).status, 403);
  assert.equal((await f.post(path, { ...input, actor: 'human' })).status, 400);
  const response = await f.post(path, input);
  assert.equal(response.status, 200);
  const p = (await response.json()).data;
  const confirm = { id: p.id, digest: p.digest, humanReviewed: true, allowedScopes: [] };
  assert.equal(
    (await f.post('/api/human/personal-data/clear', { ...confirm, humanReviewed: false })).status,
    400,
  );
  assert.equal((await f.post('/api/human/personal-data/clear', confirm)).status, 200);
  const replay = await f.post('/api/human/personal-data/clear', confirm);
  assert.equal(replay.status, 409);
  const failure = await replay.json();
  assert.match(failure.error.message, /重新预览/);
  assert.equal(typeof failure.traceId, 'string');
  assert.doesNotMatch(JSON.stringify(failure), /Private fixture/);
  assert.deepEqual(f.runtime.ledger.read(), f.before);
  assert.equal(f.runtime.service.store.require('profile', 'local').bio, '');
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
});
test('HTTP exports carry selected original values only, and an intervening profile edit invalidates an export preview', async (t) => {
  const f = await fixture(t);
  const path = '/api/human/personal-data/preview';
  const input = { categories: ['PROFILE'], action: 'EXPORT', allowedScopes: [] };
  const p = (await (await f.post(path, input)).json()).data;
  const confirm = (preview) => ({
    id: preview.id,
    digest: preview.digest,
    humanReviewed: true,
    allowedScopes: [],
  });
  f.runtime.service.store.put(
    'profile',
    'local',
    { displayName: 'Updated fixture name', bio: '', mode: 'LOCAL_SINGLE_USER' },
    1,
  );
  assert.equal((await f.post('/api/human/personal-data/export', confirm(p))).status, 409);
  const fresh = (await (await f.post(path, input)).json()).data;
  const exported = await f.post('/api/human/personal-data/export', confirm(fresh));
  assert.equal(exported.status, 200);
  const data = (await exported.json()).data;
  assert.equal(data.scope, 'SELECTED_PERSONAL_FIELDS');
  assert.deepEqual(data.records[0].data, { displayName: 'Updated fixture name', bio: '' });
  assert.doesNotMatch(JSON.stringify(data), /nominalCost|tradeIntent|launchToken|csrfToken/);
  assert.deepEqual(f.runtime.ledger.read(), f.before);
});

const recordPath = '/api/human/personal-records/';
const recordQuery = { kind: 'CHAT', allowedScopes: ['portfolio'] };
const recordFor = (row, action = 'REMOVE') => ({
  ...recordQuery,
  id: row.id,
  revision: row.revision,
  action,
});
async function recordOk(response, status = 200) {
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body.error));
  return body.data;
}
test('personal record API requires login, CSRF and narrow scopes and rejects protected kinds before reading or removing anything', async (t) => {
  const { raw, post, runtime, before } = await fixture(t);
  const endpoint = recordPath + 'query';
  const input = { ...recordQuery, offset: 0 };
  assert.equal((await raw(endpoint, { method: 'POST' })).status, 401);
  assert.equal((await post(endpoint, input, { origin: 'http://wrong.invalid' })).status, 403);
  assert.equal((await post(endpoint, input, { 'x-trading-csrf': '' })).status, 403);
  assert.equal((await post(endpoint, { ...input, allowedScopes: [] })).status, 403);
  for (const kind of [
    'ORDER',
    'APPROVAL',
    'LEDGER',
    'AUDIT',
    'STRATEGY',
    'SETTINGS',
    'SNAPSHOT',
    'chat',
    'file',
  ]) {
    assert.equal((await post(endpoint, { ...input, kind })).status, 400);
    assert.equal(
      (await post(recordPath + 'preview', { ...recordFor({ id: 'x', revision: 1 }), kind })).status,
      400,
    );
  }
  for (const extra of [
    { actor: 'human' },
    { humanSessionId: 'mock' },
    { offset: -1 },
    { allowedScopes: ['broker'] },
  ])
    assert.equal((await post(endpoint, { ...input, ...extra })).status, 400);
  assert.deepEqual(runtime.ledger.read(), before);
  assert.equal(runtime.service.store.list('personalRecordReceipt').length, 0);
  assert.equal(
    runtime.service
      .modelTools(['portfolio', 'files', 'researchWrite'])
      .some((x) => /personal.?record|personal.?data|disconnect|logout/i.test(x.name)),
    false,
  );
});
test('personal record API rejects a stale trash preview after restore and requires new explicit confirmation', async (t) => {
  const { runtime, post, before } = await fixture(t);
  const chat = await recordOk(await post('/api/chats', { title: 'local synthetic' }), 201);
  const req = recordFor(chat);
  const inUse = await recordOk(await post(recordPath + 'preview', req));
  assert.deepEqual(inUse.blockers, ['TRASH_FIRST']);
  assert.equal(inUse.ticket, null);
  const update = async (row, action) =>
    recordOk(await post('/api/chats/' + row.id + '/' + action, { revision: row.revision }));
  const trashed = await update(chat, 'trash');
  const preview = async (row) => {
    const r = recordFor(row);
    return {
      ...r,
      ticket: (await recordOk(await post(recordPath + 'preview', r))).ticket,
      humanReviewed: true,
    };
  };
  const previous = await preview(trashed);
  const restored = await update(trashed, 'restore');
  assert.equal((await post(recordPath + 'remove', previous)).status, 409);
  const fresh = await preview(await update(restored, 'trash'));
  assert.equal((await post(recordPath + 'remove', { ...fresh, humanReviewed: false })).status, 400);
  assert.equal((await post(recordPath + 'remove', { ...fresh, allowedScopes: [] })).status, 403);
  assert.equal((await post(recordPath + 'export', fresh)).status, 409);
  const result = await recordOk(await post(recordPath + 'remove', fresh));
  assert.equal(result.retainedAudit, true);
  assert.equal(result.erasedFromBackups, false);
  assert.equal((await post(recordPath + 'remove', fresh)).status, 409);
  assert.equal(runtime.service.store.get('chat', chat.id), null);
  assert.deepEqual(runtime.ledger.read(), before);
});
test('personal record API exports exact attachment bytes, detects a new protected link and keeps unrelated records', async (t) => {
  const { runtime, post, before } = await fixture(t);
  const content = '# 文档\n价格 012.3300\n';
  const file = await recordOk(
    await post('/api/files', { name: 'fixture.md', content, mimeType: 'text/markdown' }),
    201,
  );
  const input = { kind: 'FILE', allowedScopes: ['files'] };
  const listed = await recordOk(await post(recordPath + 'query', { ...input, offset: 0 }));
  assert.equal(listed.items[0].id, file.id);
  assert.doesNotMatch(JSON.stringify(listed), /012\.3300|checksum/);
  const prepare = async (action) => {
    const r = { ...input, id: file.id, revision: file.revision, action };
    return {
      ...r,
      ticket: (await recordOk(await post(recordPath + 'preview', r))).ticket,
      humanReviewed: true,
    };
  };
  const output = await recordOk(await post(recordPath + 'export', await prepare('EXPORT')));
  assert.equal(output.record.content, content);
  assert.doesNotMatch(JSON.stringify(output), /parsed|nominalCost|launchToken|csrfToken/);
  const confirmation = await prepare('REMOVE');
  const protectedRow = runtime.service.store.put(
    'approval',
    'private',
    { attachments: [file.id] },
    0,
  );
  const response = await post(recordPath + 'remove', confirmation);
  assert.equal(response.status, 409);
  assert.doesNotMatch(await response.text(), /012\.3300|private|fixture\.md/);
  assert.deepEqual(runtime.service.store.require('approval', 'private'), protectedRow);
  assert.equal(runtime.service.store.require('file', file.id).content, content);
  assert.deepEqual(runtime.ledger.read(), before);
});
test('personal record logout revokes both field and record approvals across logins without erasing data', async (t) => {
  const { raw, post, runtime, before, loginLink } = await fixture(t);
  const c = await recordOk(await post('/api/chats', { title: 'unchanged' }), 201);
  const r = recordFor(c, 'EXPORT');
  const p = await recordOk(await post(recordPath + 'preview', r));
  const q = await recordOk(
    await post('/api/human/personal-data/preview', {
      categories: ['PROFILE'],
      action: 'CLEAR',
      allowedScopes: [],
    }),
  );
  const exportInput = { ...r, ticket: p.ticket, humanReviewed: true };
  const clearInput = { id: q.id, digest: q.digest, humanReviewed: true, allowedScopes: [] };
  const logout = await post('/api/logout', {});
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  const auth = await raw(loginLink);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const headers = {
    cookie,
    'x-trading-csrf': (await recordOk(await raw('/api/session', { headers: { cookie } })))
      .csrfToken,
  };
  for (const [path, body] of [
    [recordPath + 'export', exportInput],
    ['/api/human/personal-data/clear', clearInput],
  ]) {
    assert.equal((await post(path, body)).status, 401);
    assert.equal((await post(path, body, headers)).status, 409);
  }
  const refreshed = await recordOk(await post(recordPath + 'preview', r, headers));
  const data = await recordOk(
    await post(recordPath + 'export', { ...exportInput, ticket: refreshed.ticket }, headers),
  );
  assert.equal(data.record.title, 'unchanged');
  assert.equal(runtime.service.store.require('profile', 'local').bio, 'Private fixture bio');
  assert.deepEqual(runtime.ledger.read(), before);
});
