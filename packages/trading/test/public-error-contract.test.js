import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorBody, TradingError } from '../errors.js';
import { ProviderError } from '../../domain/src/provider-error.ts';
import { QuantError } from '../../domain/src/quant-errors.ts';
import { PiRunError } from '../../contracts/src/pi-runtime-error.ts';
import { CompatibilityBoundary } from '../../application/src/compatibility-boundary.ts';
import { TradingService } from '../service.js';
import { createHttpHandler } from '../integration.js';
import { catalog, validateInput } from '../catalog.js';

const privateText = 'DO_NOT_EXPOSE_SUPPLIER_CREDENTIAL';
const forged = (name) =>
  Object.assign(new Error(privateText), {
    name,
    code: 'UPSTREAM_ERROR',
    status: 502,
    details: { apiKey: privateText },
  });

test('public error projection rejects spoofed class names, transport details and invalid diagnostic codes', () => {
  for (const name of ['ProviderError', 'PiRuntimeError', 'QuantError']) {
    for (const failure of [forged(name), { name, code: 'ERROR', message: privateText }]) {
      assert.equal(errorBody(failure).code, 'OPERATION_FAILED');
      assert.doesNotMatch(JSON.stringify(errorBody(failure)), new RegExp(privateText));
    }
  }
  for (const failure of [
    new TradingError('unsafe\ncode', privateText),
    new ProviderError('INVALID_INPUT', privateText, 200),
  ]) {
    assert.equal(errorBody(failure).code, 'OPERATION_FAILED');
    assert.doesNotMatch(JSON.stringify(errorBody(failure)), new RegExp(privateText));
  }
  assert.equal(errorBody(forged('AbortError')).code, 'CANCELLED');
  assert.doesNotMatch(JSON.stringify(errorBody(forged('AbortError'))), new RegExp(privateText));
});

test('deliberate typed failures retain actionable safe messages, status policy and explicit details', () => {
  for (const failure of [
    new ProviderError('UNCONFIGURED', 'Source is not configured', 503),
    new QuantError('Quantity must be positive'),
    new PiRunError('TIMEOUT', 'Turn exceeded its timeout', 504),
  ]) {
    assert.deepEqual(errorBody(failure), {
      code: failure.code,
      message: failure.message,
      details: {},
    });
  }
  assert.deepEqual(
    errorBody(
      new TradingError('VERSION_CONFLICT', 'Refresh the selected version', 409, { revision: 2 }),
    ),
    { code: 'VERSION_CONFLICT', message: 'Refresh the selected version', details: { revision: 2 } },
  );
});

test('compatibility normalization and validation callbacks cannot reclassify private exception text as a public error', async () => {
  const descriptor = catalog.find((row) => row.operation === 'market.quote');
  const events = [];
  let validationFault = false;
  const boundary = new CompatibilityBoundary({
    catalog: [descriptor],
    groups: [
      {
        'market.quote': () => {
          throw forged('ProviderError');
        },
      },
    ],
    audit: (row) => events.push(row),
    validate: (input, schema) => {
      if (validationFault) throw new Error(privateText);
      validateInput(input, schema);
    },
    hash: () => 'hashed-input',
    id: () => 'host-id',
    isClosing: () => false,
  });
  await assert.rejects(
    boundary.execute('market.quote', descriptor.example),
    (error) => error.code === 'OPERATION_FAILED' && !error.message.includes(privateText),
  );
  validationFault = true;
  await assert.rejects(
    boundary.execute('market.quote', descriptor.example),
    (error) => error.code === 'INVALID_INPUT' && !error.message.includes(privateText),
  );
  assert.equal(events.length, 2);
  assert(
    events.every(
      (event) =>
        event.traceId === 'host-id' && event.taskId === 'host-id' && event.status === 'ERROR',
    ),
  );
  assert.doesNotMatch(JSON.stringify(events), new RegExp(privateText));
});

function service(t, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'public-error-contract-'));
  const service = new TradingService({ path: join(root, 'store.sqlite'), ...extra });
  t.after(async () => {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  });
  return service;
}

test('actual compatibility HTTP and durable audit preserve diagnostic IDs without exposing forged provider errors', async (t) => {
  const s = service(t, {
    providers: {
      request: async () => {
        throw forged('ProviderError');
      },
      capabilities: () => ({}),
    },
  });
  const handler = createHttpHandler(s);
  const response = await handler(
    new Request('http://localhost/api/trading-workbench', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation: 'market.quote', args: { symbol: 'ABC' } }),
    }),
  );
  assert.equal(response.status, 500);
  const body = await response.json();
  assert.equal(body.error.code, 'OPERATION_FAILED');
  assert.equal(body.traceId, response.headers.get('x-trading-trace-id'));
  const event = s.store.events().find((event) => event.operation === 'market.quote');
  assert.equal(event.traceId, body.traceId);
  assert(event.taskId);
  assert.equal(event.code, 'OPERATION_FAILED');
  assert.doesNotMatch(JSON.stringify({ body, events: s.store.events() }), new RegExp(privateText));
  assert.equal(s.store.list('tradeIntent').length, 0);
});

test('conversation failure records do not persist an injected runtime error message', async (t) => {
  const s = service(t, {
    config: {
      pi: {
        enabled: true,
        provider: 'test',
        model: 'fixed-fixture',
        apiKeyEnv: 'EXPLICIT_FIXTURE_ONLY',
      },
    },
    runner: async () => {
      throw forged('PiRuntimeError');
    },
  });
  const chat = await s.execute('chat.create', { title: 'Synthetic error contract' });
  await assert.rejects(s.execute('chat.send', { id: chat.id, message: 'Synthetic request' }));
  const record = s.store.get('chat', chat.id);
  assert.equal(record.lastError.code, 'OPERATION_FAILED');
  assert.doesNotMatch(JSON.stringify({ record, audit: s.store.events() }), new RegExp(privateText));
  assert.equal(s.store.list('tradeIntent').length, 0);
});
