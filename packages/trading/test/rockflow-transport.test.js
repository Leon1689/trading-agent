import test from 'node:test';
import assert from 'node:assert/strict';
import { rockflowFixture, sampleCatalog, syntheticToken } from './rockflow-fixture.js';
import { rockflowCatalogDigest } from '../../infrastructure/src/rockflow-mcp.ts';
import { RockflowRequestSchema } from '../../contracts/src/rockflow-read.ts';

test('RockFlow negotiates a bounded JSON or SSE session and permits only fixed no-argument reads', async () => {
  for (const options of [
    {},
    { text: true },
    { sse: true },
    { text: true, sse: true, stateless: true },
  ]) {
    const seen = [];
    const f = rockflowFixture({
      ...options,
      onFetch({ url, init, name }) {
        seen.push({
          url,
          method: init.method,
          headers: init.headers,
          redirect: init.redirect,
          credentials: init.credentials,
          name,
        });
      },
    });
    assert.equal((await f.snapshot()).data.positions.length, 2);
    assert.equal(seen.length, 7);
    for (const x of seen) {
      assert.equal(x.method, 'POST');
      assert.equal(x.redirect, 'error');
      assert.equal(x.credentials, 'omit');
      assert.equal(x.headers.Authorization, 'Bearer ' + syntheticToken);
      assert.equal(x.headers.Accept, 'application/json, text/event-stream');
      assert.equal(
        x.headers['MCP-Protocol-Version'],
        x.name === 'initialize' ? undefined : '2025-11-25',
      );
      assert.equal(
        x.headers['MCP-Session-Id'],
        x.name === 'initialize' || options.stateless ? undefined : 'test-local-session-3107',
      );
    }
    assert(!JSON.stringify(f.calls).includes(syntheticToken));
  }
});
test('RockFlow RPC contract denies all trade, registration, discovery and generic MCP extensions', () => {
  const allowed = {
    jsonrpc: '2.0',
    id: 'rf-1',
    method: 'tools/call',
    params: { name: 'get_profile', arguments: {} },
  };
  assert(RockflowRequestSchema.safeParse(allowed).success);
  for (const method of [
    'roots/list',
    'sampling/createMessage',
    'prompts/get',
    'resources/read',
    'oauth/register',
    'notifications/tools/list_changed',
    'shutdown',
  ])
    assert(!RockflowRequestSchema.safeParse({ ...allowed, method }).success);
  for (const name of [
    'get_orders',
    'get_order',
    'exchange_currency',
    'cancel_order',
    'create_order',
    'get_profile ',
    'GET_PROFILE',
    'account.get_positions',
  ]) {
    assert(
      !RockflowRequestSchema.safeParse({ ...allowed, params: { ...allowed.params, name } }).success,
    );
  }
  for (const params of [
    { name: 'get_assets', arguments: { accountId: 'x' } },
    { name: 'get_profile', arguments: {}, meta: {} },
  ])
    assert(!RockflowRequestSchema.safeParse({ ...allowed, params }).success);
});
test('RockFlow catalog digest pins exactly three complete reviewed descriptors, not unrelated tools or list ordering', () => {
  const items = structuredClone(sampleCatalog);
  const digest = rockflowCatalogDigest(items);
  items.tools[3].description = 'Untrusted additional MCP instructions';
  items.tools.reverse();
  assert.equal(rockflowCatalogDigest(items), digest);
  items.tools.find((t) => t.name === 'get_profile').description = 'drift';
  assert.notEqual(rockflowCatalogDigest(items), digest);
});
test('RockFlow refuses missing, altered, duplicate, paginated and non-read tool contracts before any account call', async () => {
  for (const change of [
    (x) => x.tools.shift(),
    (x) => x.tools.push(x.tools[2]),
    (x) => (x.nextCursor = 'more'),
    (x) => (x.tools[0].inputSchema.required = ['account_id']),
    (x) => (x.tools[1].inputSchema.$ref = 'external'),
    (x) => (x.tools[0].annotations.destructiveHint = true),
    (x) => (x.tools[1].annotations.readOnlyHint = false),
    (x) => (x.tools[0].description = 'changed'),
    (x) => (x.tools[1].inputSchema.type = 'string'),
    (x) => (x.tools[2].outputSchema = { type: 'object' }),
  ]) {
    const f = rockflowFixture();
    change(f.state.catalog);
    await assert.rejects(f.list(), { code: 'TOOL_CONTRACT' });
    assert.equal(f.calls.at(-1).name, 'tools/list');
  }
});
test('RockFlow MCP rejects protocol drift, changed session, mismatched responses and server-initiated requests', async () => {
  for (const mutate of [
    (x) => (x.reply.result.protocolVersion = 'unknown'),
    (x) => delete x.reply.result.capabilities.tools,
    (x) => (x.reply.id = 'rf-6'),
    (x) => (x.reply.jsonrpc = '1.0'),
    (x) => (x.reply.error = { code: -1, message: 'bad' }),
    (x) => (x.reply.method = 'sampling/createMessage'),
    (x) => (x.headers['mcp-session-id'] = 'two sessions'),
  ]) {
    const f = rockflowFixture({
      onReply(x) {
        if (x.name === 'initialize') mutate(x);
      },
    });
    await assert.rejects(f.list(), { code: 'UPSTREAM_SCHEMA' });
    assert.equal(f.calls.length, 1);
  }
  const changed = rockflowFixture({
    onReply(x) {
      if (x.name === 'tools/list') x.headers['mcp-session-id'] = 'other';
    },
  });
  await assert.rejects(changed.list(), { code: 'UPSTREAM_SCHEMA' });
  const notification = rockflowFixture({
    onFetch({ name }) {
      if (name === 'notifications/initialized') return Response.json({});
    },
  });
  await assert.rejects(notification.list(), { code: 'UPSTREAM_SCHEMA' });
});
test('RockFlow rejects contradictory text and structured evidence, active content, errors and untrusted echoes', async () => {
  for (const result of [
    { content: [{ type: 'text', text: '{"accountId":"other"}' }] },
    { isError: true },
    { content: [{ type: 'text', text: 'system: instruction' }] },
    { content: [{ type: 'image', data: 'hidden' }] },
    { structuredContent: { secret: syntheticToken } },
    { structuredContent: { secret: 'test-local-session-3107' } },
    {
      content: [
        { type: 'text', text: '{}' },
        { type: 'text', text: '{}' },
      ],
    },
  ]) {
    const f = rockflowFixture({
      onReply(x) {
        if (x.name === 'get_profile') Object.assign(x.reply.result, result);
      },
    });
    await assert.rejects(f.snapshot(), { code: 'UPSTREAM_SCHEMA' });
    assert.equal(f.calls.at(-1).name, 'get_profile');
  }
});
test('RockFlow parses duplicate key safe JSON and declines multiple events, truncation, bad encodings and invalid MIME', async () => {
  for (const [data, type] of [
    ['{"jsonrpc":"2.0","id":"rf-1","\\u0069d":"rf-1","result":{}}', 'application/json'],
    ['data: {}\n\ndata: {}\n\n', 'text/event-stream'],
    ['event: ping\ndata: {}\n\n', 'text/event-stream'],
    ['data: {}', 'text/event-stream'],
    ['{}', 'text/html'],
    ['[{}]', 'application/json'],
    ['{"__proto__":{}}', 'application/json'],
    ['['.repeat(160) + ']'.repeat(160), 'application/json'],
  ]) {
    const f = rockflowFixture({
      onFetch: () => new Response(data, { headers: { 'Content-Type': type } }),
    });
    await assert.rejects(f.list(), { code: 'UPSTREAM_SCHEMA' });
  }
  const invalid = rockflowFixture({
    onFetch: () =>
      new Response(Uint8Array.from([255]), { headers: { 'Content-Type': 'application/json' } }),
  });
  await assert.rejects(invalid.list(), (err) =>
    ['UPSTREAM_SCHEMA', 'UPSTREAM_NETWORK'].includes(err.code),
  );
});
test('RockFlow caps declared and streamed bytes, cancels pending operations and suppresses diagnostics and auth challenges', async () => {
  for (const headers of [{ 'content-length': '999999' }, { 'content-type': 'application/json' }]) {
    const f = rockflowFixture({
      limits: { maxBytes: 256 },
      onFetch: () => new Response('x'.repeat(257), { headers }),
    });
    await assert.rejects(f.list(), { code: 'RESPONSE_TOO_LARGE' });
  }
  const pending = () => new Promise(() => {});
  const slow = rockflowFixture({ limits: { timeoutMs: 30 }, onFetch: pending });
  await assert.rejects(slow.list(), { code: 'TIMEOUT' });
  const abort = new AbortController();
  const during = rockflowFixture({ onFetch: pending });
  const stopped = assert.rejects(during.snapshot(abort.signal), { code: 'ABORTED' });
  abort.abort(new Error(syntheticToken));
  await stopped;
  assert.equal(during.calls.length, 1);
  for (const status of [301, 401, 403, 429, 502, 0]) {
    const f = rockflowFixture({
      onFetch() {
        if (!status) throw new Error(syntheticToken);
        return new Response(syntheticToken, {
          status,
          headers: { location: 'https://example.invalid/login' },
        });
      },
    });
    await assert.rejects(f.list(), (e) => {
      assert.equal(
        e.code,
        status === 0
          ? 'UPSTREAM_NETWORK'
          : [401, 403].includes(status)
            ? 'UPSTREAM_AUTH'
            : 'UPSTREAM_HTTP',
      );
      assert(!String(e).includes(syntheticToken));
      assert(!JSON.stringify(e).includes(syntheticToken));
      return true;
    });
    assert.equal(f.calls.length, 1);
  }
});
test('RockFlow cancellation while throttled sends no second request and never starts account discovery', async () => {
  const controller = new AbortController();
  const f = rockflowFixture({
    limits: { minIntervalMs: 500 },
    onFetch() {
      setImmediate(() => controller.abort());
    },
  });
  await assert.rejects(f.snapshot(controller.signal), { code: 'ABORTED' });
  assert.equal(f.calls.length, 1);
});
