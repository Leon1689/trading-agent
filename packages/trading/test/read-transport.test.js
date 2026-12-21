import test from 'node:test';
import assert from 'node:assert/strict';
import { ReadOnlyTransport } from '../../infrastructure/src/read-transport.ts';
import { ProviderError } from '../providers.js';
const settings = { timeoutMs: 1000, maxBytes: 1024, minIntervalMs: 0 };
const code = (value) => (error) => error instanceof ProviderError && error.code === value;

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('GET transport fixes hosts, rejects URL/path overrides and redacts credential values', async () => {
  const calls = [];
  const transport = new ReadOnlyTransport(settings, {
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return Response.json({
        data: ['private key', 'private%20key', { note: 'prefix private key suffix' }],
      });
    },
  });
  const value = await transport.get(
    'fmp',
    '/quote',
    { symbol: 'AAPL', limit: 2, ignored: undefined },
    { apikey: 'private key' },
  );
  assert.deepEqual(value.data, ['[REDACTED]', '[REDACTED]', { note: 'prefix [REDACTED] suffix' }]);
  assert.equal(calls[0].url.origin, 'https://financialmodelingprep.com');
  assert.equal(calls[0].url.pathname, '/stable/quote');
  assert.equal(calls[0].url.searchParams.get('symbol'), 'AAPL');
  assert.equal(calls[0].url.href.includes('private'), false);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.redirect, 'error');
  for (const path of [
    'https://elsewhere.test/',
    '//elsewhere.test/',
    '/../orders',
    '/%2e%2e/orders',
    '/%2Forders',
    '/quote?apikey=bad',
    '/quote#fragment',
    '/a\\b',
    '/a/%',
  ]) {
    await assert.rejects(transport.get('fmp', path), code('INVALID_INPUT'));
  }
  await assert.rejects(transport.get('other', '/quote'), code('INVALID_INPUT'));
  await assert.rejects(transport.get('fmp', '/quote', { limit: Infinity }), code('INVALID_INPUT'));
  assert.equal(calls.length, 1);
  for (const ibkrBaseUrl of [
    'https://example.com/v1/api',
    'https://user:pass@localhost/v1/api',
    'http://localhost/v1/api?token=x',
  ]) {
    assert.throws(
      () => new ReadOnlyTransport({ ...settings, ibkrBaseUrl }),
      code('INVALID_CONFIG'),
    );
  }
  await assert.rejects(transport.get('ibkr', '/portfolio/accounts'), code('UNCONFIGURED'));
});

test('deadline returns even when fetch ignores abort; a late body is discarded and the next request can run', async () => {
  const waiting = deferred();
  let calls = 0;
  let cancelled = 0;
  const transport = new ReadOnlyTransport(
    { ...settings, timeoutMs: 25 },
    {
      fetchImpl: async () => {
        if (++calls === 1) return waiting.promise;
        return Response.json({ data: 'recovered' });
      },
    },
  );
  const started = Date.now();
  await assert.rejects(transport.get('fmp', '/quote'), code('TIMEOUT'));
  assert(Date.now() - started < 500);
  const late = new Response(
    new ReadableStream({
      cancel() {
        cancelled++;
      },
    }),
  );
  waiting.resolve(late);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cancelled, 1);
  assert.deepEqual(await transport.get('fmp', '/quote'), { data: 'recovered' });
  assert.equal(calls, 2);
});

test('queued cancellation does not start its fetch and independent providers do not share a queue', async () => {
  const waiting = deferred();
  const started = deferred();
  const calls = [];
  const transport = new ReadOnlyTransport(settings, {
    fetchImpl: async (url) => {
      calls.push(url.pathname);
      if (url.pathname === '/stable/quote') {
        started.resolve();
        await waiting.promise;
      }
      return Response.json([]);
    },
  });
  const first = transport.get('fmp', '/quote');
  await started.promise;
  const controller = new AbortController();
  const second = transport.get('fmp', '/profile', {}, {}, controller.signal);
  const third = transport.get('fmp', '/news/stock');
  controller.abort();
  await assert.rejects(second, code('ABORTED'));
  await transport.get('kalshi', '/markets');
  assert.deepEqual(calls, ['/stable/quote', '/trade-api/v2/markets']);
  waiting.resolve();
  await Promise.all([first, third]);
  assert.deepEqual(calls, ['/stable/quote', '/trade-api/v2/markets', '/stable/news/stock']);
});

test('slow body reads time out, cancel the reader and never return a partial JSON response', async () => {
  let cancelled = 0;
  const transport = new ReadOnlyTransport(
    { ...settings, timeoutMs: 25 },
    {
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"data":'));
            },
            cancel() {
              cancelled++;
            },
          }),
        ),
    },
  );
  await assert.rejects(transport.get('fmp', '/quote'), code('TIMEOUT'));
  assert.equal(cancelled, 1);
});

test('HTTP errors and byte limits dispose bodies without exposing upstream secrets', async () => {
  for (const status of [401, 403, 429, 500]) {
    let cancelled = 0;
    const transport = new ReadOnlyTransport(settings, {
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            cancel() {
              cancelled++;
            },
          }),
          { status },
        ),
    });
    await assert.rejects(
      transport.get('fmp', '/quote', {}, { apikey: 'secret-value' }),
      (error) => {
        assert(!error.message.includes('secret-value'));
        return (
          error instanceof ProviderError &&
          error.status === ([401, 403].includes(status) ? status : 502)
        );
      },
    );
    assert.equal(cancelled, 1);
  }
  let cancelled = 0;
  const transport = new ReadOnlyTransport(
    { ...settings, maxBytes: 256 },
    {
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('x'.repeat(300)));
            },
            cancel() {
              cancelled++;
            },
          }),
        ),
    },
  );
  await assert.rejects(transport.get('fmp', '/quote'), code('RESPONSE_TOO_LARGE'));
  assert.equal(cancelled, 1);
});

test('response boundary rejects invalid, nonfinite or excessively nested JSON', async () => {
  for (const body of ['not-json', '{"value":1e999}', '['.repeat(130) + '0' + ']'.repeat(130)]) {
    const transport = new ReadOnlyTransport(
      { ...settings, maxBytes: 2000 },
      { fetchImpl: async () => new Response(body) },
    );
    await assert.rejects(transport.get('fmp', '/quote'), code('UPSTREAM_SCHEMA'));
  }
});

test('IBKR order source decimals preserve secondary quantities even when ordinary JSON would round them away', async () => {
  const t = new ReadOnlyTransport(
    { ...settings, ibkrBaseUrl: 'https://localhost:5000/v1/api' },
    {
      fetchImpl: async () =>
        new Response(
          '{"total_size":2.0000000000000001,"cum_fill":1e-999,"remaining":0.0000000000000000001,"filled":1e-999}',
        ),
    },
  );
  const data = await t.get('ibkr', '/iserver/account/orders', { accountId: 'DU1' });
  assert.deepEqual(data, {
    total_size: '2.0000000000000001',
    cum_fill: '1e-999',
    remaining: '0.0000000000000000001',
    filled: '1e-999',
  });
});
