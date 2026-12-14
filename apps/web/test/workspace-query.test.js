import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkspaceQuery } from '../src/app/workspace-query.ts';
import { ApiClient } from '../src/shared/api.ts';

const privateHit = {
  kind: 'STRATEGY',
  id: 'strategy-1',
  title: 'Synthetic private research',
  excerpt: 'private description',
  updatedAt: null,
};
const page = (items = [], offset = 0) => ({
  items,
  total: offset + items.length,
  limit: 30,
  offset,
  hasMore: false,
  complete: true,
});
function pending() {
  const calls = [];
  const updates = [];
  const channel = new WorkspaceQuery({
    write(path, body, schema, method, signal) {
      assert.equal(path, '/api/search');
      assert.equal(method, 'POST');
      const gate = Promise.withResolvers();
      calls.push({ ...gate, body, signal });
      return gate.promise.then((value) => schema.parse(value));
    },
  });
  return {
    calls,
    updates,
    channel,
    run: (...args) => channel.search(...args, (v) => updates.push(v)),
  };
}
test('revoked private search cannot publish delayed titles, excerpts or counts even when transport ignores cancellation', async () => {
  const f = pending();
  const work = f.run('  synthetic  ', true, 0);
  assert.equal(f.calls[0].body.query, 'synthetic');
  assert.ok(f.calls[0].body.allowedScopes.includes('portfolio'));
  f.channel.cancel();
  assert.ok(f.calls[0].signal.aborted);
  f.calls[0].resolve(page([privateHit]));
  await work;
  assert.deepEqual(f.updates, [{ status: 'pending' }]);
});
test('a newer restricted query replaces a private page and rejects a late success without reusing grants', async () => {
  const f = pending();
  const old = f.run('before', true, 30);
  const now = f.run('after', false, 0);
  assert.ok(f.calls[0].signal.aborted);
  assert.equal(f.calls[0].body.offset, 30);
  assert.deepEqual(f.calls[1].body.allowedScopes, ['market', 'compute', 'predict']);
  assert.equal(f.calls[1].body.includeDeleted, false);
  f.calls[1].resolve(page());
  await now;
  f.calls[0].resolve(page([privateHit], 30));
  await old;
  assert.deepEqual(f.updates, [
    { status: 'pending' },
    { status: 'pending' },
    { status: 'complete', page: page() },
  ]);
});
test('a late search failure cannot reset a newer query or its close handler', async () => {
  const f = pending();
  const old = f.run('history', true, 0);
  const now = f.run('history', false, 0);
  f.calls[0].reject(new Error('stale private failure'));
  await old;
  assert.equal(f.calls[1].signal.aborted, false);
  f.channel.cancel();
  assert.equal(f.calls[1].signal.aborted, true);
  f.calls[1].reject(new Error('dialog closed'));
  await now;
  assert.deepEqual(f.updates, [{ status: 'pending' }, { status: 'pending' }]);
});
test('wrong-page responses and malformed totals never enter search state, and a later authorized hit is recoverable', async () => {
  const f = pending();
  for (const invalid of [
    page([privateHit], 30),
    { ...page(), total: -1 },
    { ...page(), limit: 500 },
  ]) {
    const req = f.run('private', true, 0);
    f.calls.at(-1).resolve(invalid);
    await req;
    assert.equal(f.updates.at(-1).status, 'failed');
  }
  const next = f.run('private', true, 0);
  f.calls.at(-1).resolve(page([privateHit]));
  await next;
  assert.deepEqual(f.updates.at(-1), { status: 'complete', page: page([privateHit]) });
});
test('closing a pending browser search aborts the HTTP read and leaves no stale result', async () => {
  const started = Promise.withResolvers();
  const body = Promise.withResolvers();
  const response = (data) =>
    new Response(JSON.stringify({ ok: true, data, traceId: 'search-fixture' }));
  const api = new ApiClient(async (path, init) => {
    if (path === '/api/session')
      return response({
        csrfToken: 'SYNTHETIC',
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      });
    started.resolve(init.signal);
    return body.promise;
  });
  await api.connect();
  const channel = new WorkspaceQuery(api);
  const updates = [];
  const work = channel.search('view', true, 0, (v) => updates.push(v));
  const signal = await started.promise;
  channel.cancel();
  body.resolve(response(page([privateHit])));
  await work;
  assert.ok(signal.aborted);
  assert.deepEqual(updates, [{ status: 'pending' }]);
});
