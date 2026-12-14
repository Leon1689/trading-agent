import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareNativeTurnInput,
  nativeToolsForTurn,
} from '../../agent-runtime/src/native-turn-input.ts';
import { NATIVE_PRIVATE_SCOPES } from '../../contracts/src/native-turn.ts';
const definition = () => ({
  name: 'research_example',
  description: 'Synthetic research',
  parameters: {
    type: 'object',
    properties: { value: { type: 'number' } },
    additionalProperties: false,
  },
  execute: () => ({ content: [{ type: 'text', text: 'synthetic' }] }),
});
const input = (overrides = {}) => ({
  message: 'Explicit question',
  messages: [],
  scopes: ['compute'],
  attachments: [],
  tools: [definition()],
  onEvent: undefined,
  ...overrides,
});

test('turn parsing isolates array/definition metadata and preserves legacy entries, callbacks and schema keywords', () => {
  const called = [];
  const event = (value) => called.push(value);
  const params = {
    type: 'object',
    $defs: { item: { type: 'string' } },
    properties: { x: { $ref: '#/$defs/item' } },
    'x-provider-metadata': { retained: true },
  };
  const source = input({
    scopes: ['compute', 'broker'],
    messages: [{ role: 'future-role', untouched: true }],
    onEvent: event,
    tools: [
      {
        ...definition(),
        label: 'Research',
        parameters: params,
        optionalMetadata: { preserved: true },
      },
    ],
  });
  const parsed = prepareNativeTurnInput(source, false);
  assert.deepEqual(parsed.messages, source.messages);
  assert.deepEqual(parsed.tools[0].parameters, params);
  assert.deepEqual(parsed.tools[0].optionalMetadata, { preserved: true });
  assert.equal(parsed.onEvent, event);
  assert.equal(parsed.tools[0].execute, source.tools[0].execute);
  source.scopes.push('shell');
  source.messages.push({ role: 'another' });
  source.tools[0].name = 'orders_submit';
  assert.deepEqual(parsed.scopes, ['compute', 'broker']);
  assert.equal(parsed.messages.length, 1);
  assert.equal(parsed.tools[0].name, 'research_example');
  parsed.onEvent('unchanged callback');
  assert.deepEqual(called, ['unchanged callback']);
  // Legacy message semantics and nested TypeBox schema semantics are owned downstream, not claimed here.
});

test('UTF-8 budget is measured in bytes and empty text requires a validated image', () => {
  const text = '界'.repeat(Math.floor((1024 * 1024) / 3));
  assert.equal(prepareNativeTurnInput(input({ message: text }), false).message, text);
  for (const message of [text + '界', 'a'.repeat(1024 * 1024 + 1), '', ' \n ', null, 1])
    assert.throws(() => prepareNativeTurnInput(input({ message }), false), {
      code: 'INVALID_INPUT',
    });
});

test('every original data scope remains available and each native tool still requires its own computer grant', () => {
  assert.deepEqual(NATIVE_PRIVATE_SCOPES, [
    'trade',
    'broker',
    'ledger',
    'files',
    'portfolio',
    'resources',
    'localRead',
    'localWrite',
    'shell',
  ]);
  assert.ok(Object.isFrozen(NATIVE_PRIVATE_SCOPES));
  const scopes = ['compute', 'market', 'predict', ...NATIVE_PRIVATE_SCOPES];
  assert.deepEqual(prepareNativeTurnInput(input({ scopes }), false).scopes, scopes);
  const all = ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls', 'powershell'];
  assert.deepEqual(nativeToolsForTurn(all, ['broker', 'trade']), []);
  assert.deepEqual(nativeToolsForTurn(all, ['localRead']), ['read', 'grep', 'find', 'ls']);
  assert.deepEqual(nativeToolsForTurn(all, ['localWrite']), ['edit', 'write']);
  assert.deepEqual(nativeToolsForTurn(all, ['shell']), ['bash', 'powershell']);
  assert.deepEqual(nativeToolsForTurn(['write', 'read'], scopes), ['write', 'read']);
  assert.throws(() => nativeToolsForTurn(['sudo'], scopes), { code: 'INVALID_INPUT' });
  assert.throws(() => prepareNativeTurnInput(input({ scopes: ['admin'] }), false), {
    code: 'INVALID_INPUT',
  });
});

test('duplicate, malformed, oversized and non-callable tool envelopes fail before any execution', () => {
  let calls = 0;
  const base = { ...definition(), execute: () => calls++ };
  for (const tools of [
    [base, base],
    Array.from({ length: 101 }, (_, i) => ({ ...base, name: `tool_${i}` })),
    [null],
    [{ ...base, name: 123 }],
    [{ ...base, label: 1 }],
    [{ ...base, name: '' }],
    [{ ...base, execute: null }],
    [{ ...base, parameters: 'not-a-schema' }],
    [{ ...base, parameters: [] }],
    [{ ...base, parameters: null }],
    [{ ...base, parameters: false }],
  ])
    assert.throws(() => prepareNativeTurnInput(input({ tools }), false), { code: 'INVALID_INPUT' });
  assert.equal(calls, 0);
  assert.equal(
    prepareNativeTurnInput(input({ tools: [{ ...base, parameters: true }] }), false).tools[0]
      .parameters,
    true,
  );
});

test('external tool definitions cannot shadow native abilities or obtain order actions', () => {
  for (const name of [
    'read',
    'bash',
    'edit',
    'write',
    'grep',
    'find',
    'ls',
    'powershell',
    'shell',
    'exec',
    'codemode',
    'tool_search',
    'ORDERS_SUBMIT',
    'order_confirm',
    'cancel_trade',
    'execution.replace',
  ])
    assert.throws(
      () => prepareNativeTurnInput(input({ tools: [{ ...definition(), name }] }), false),
      { code: 'CAPABILITY_DENIED' },
    );
  assert.equal(
    prepareNativeTurnInput(input({ tools: [{ ...definition(), name: 'draft_order' }] }), false)
      .tools[0].name,
    'draft_order',
  );
});

test('legacy array and event callback envelopes reject malformed values without inventing message validation', () => {
  for (const messages of [null, {}, 'history'])
    assert.throws(() => prepareNativeTurnInput(input({ messages }), false), {
      code: 'INVALID_INPUT',
    });
  for (const onEvent of [null, {}, 1, 'callback'])
    assert.throws(() => prepareNativeTurnInput(input({ onEvent }), false), {
      code: 'INVALID_INPUT',
    });
  const unknownLegacy = [{ role: 'unknown' }];
  assert.deepEqual(
    prepareNativeTurnInput(input({ messages: unknownLegacy }), false).messages,
    unknownLegacy,
  );
});

test('validated image-only turns keep bytes and the model input capability cannot be bypassed', () => {
  const image = {
    mimeType: 'image/gif',
    dataBase64: 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  };
  const value = input({ message: '', attachments: [image] });
  const parsed = prepareNativeTurnInput(value, true);
  assert.equal(parsed.images[0].data, image.dataBase64);
  assert.equal(parsed.images[0].mimeType, 'image/gif');
  assert.throws(() => prepareNativeTurnInput(value, false), { code: 'UNSUPPORTED_INPUT' });
  assert.throws(() => prepareNativeTurnInput(input({ attachments: Array(6).fill(image) }), true), {
    code: 'INVALID_INPUT',
  });
  assert.throws(
    () =>
      prepareNativeTurnInput(input({ attachments: [{ ...image, dataBase64: 'ZmFrZQ==' }] }), true),
    { code: 'INVALID_INPUT' },
  );
});
