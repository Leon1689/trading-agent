import test from 'node:test';
import assert from 'node:assert/strict';
import { createNativeModelProjection } from '../../agent-runtime/src/native-model-projection.ts';
import { emptyUsage } from '../../agent-runtime/src/runtime-support.ts';

const key = 'private-projection-fixture';
const projection = createNativeModelProjection(key);
const call = () => ({ type: 'toolCall', id: 'call-1', name: 'calculate', arguments: { value: 2 } });
const assistant = () => ({
  role: 'assistant',
  api: 'openai-completions',
  provider: 'openai',
  model: 'fixture',
  content: [{ type: 'text', text: `Result ${key}`, textSignature: 'signed' }],
  usage: emptyUsage(),
  stopReason: 'stop',
  timestamp: 123,
});

test('typed assistant projection redacts credentials and preserves all pinned metadata without mutating input', () => {
  const source = {
    ...assistant(),
    responseModel: 'actual',
    responseId: 'response-1',
    providerThinkingLevel: 'high',
    thinkingLevel: 'high',
    rawStopReason: 'end',
    endTurn: true,
    durationMs: 3,
    content: [
      ...assistant().content,
      { type: 'thinking', thinking: key, thinkingSignature: 'opaque', redacted: true },
      {
        ...call(),
        thoughtSignature: 'opaque-call',
        namespace: 'research',
        argumentsError: `bad ${key}`,
      },
    ],
    usage: {
      ...emptyUsage(),
      reasoning: 2,
      cacheWrite1h: 1,
      cost: { ...emptyUsage().cost, totalFromProvider: true },
    },
    diagnostics: [
      {
        type: 'fixture',
        timestamp: 123,
        error: { name: 'Fixture', message: key, code: 7, stack: key },
        details: { password: key },
      },
    ],
    deferred: {
      provider: 'openai',
      modelId: 'fixture',
      api: 'openai-completions',
      id: 'deferred-1',
      expiresAt: 456,
      pollAfterMs: 10,
      data: { source: 'test' },
    },
    futureMetadata: { apiKey: key, retained: true },
  };
  const original = structuredClone(source);
  const result = projection.assistant(source);
  assert.deepEqual(source, original);
  assert.equal(JSON.stringify(result).includes(key), false);
  assert.equal(result.content[0].textSignature, 'signed');
  assert.equal(result.content[1].thinkingSignature, 'opaque');
  assert.equal(result.content[2].namespace, 'research');
  assert.deepEqual(result.usage, source.usage);
  assert.deepEqual(result.deferred, source.deferred);
  assert.deepEqual(result.futureMetadata, { apiKey: '[REDACTED]', retained: true });
  assert.equal(result.responseId, 'response-1');
  assert.equal(result.thinkingLevel, 'high');
  assert.equal(result.diagnostics[0].error.code, 7);
});

test('system, user, assistant and tool-result transcripts retain tool updates, images and nested calls', () => {
  const messages = [
    {
      role: 'system',
      content: [{ type: 'text', text: 'policy' }],
      timestamp: 1,
      sections: { instructions: key, removed: null },
      toolsRemoved: [{ name: 'old' }],
      toolsAdded: [
        {
          name: 'calculate',
          description: 'fixture',
          parameters: { type: 'object', $defs: { x: { type: 'number' } } },
          constrainedSampling: {
            type: 'grammar',
            variants: { openai_lark: 'fixture', openai_regex: '.*' },
          },
        },
      ],
    },
    {
      role: 'user',
      content: [{ type: 'image', data: 'aW1hZ2U=', mimeType: 'image/png' }],
      timestamp: 2,
    },
    assistant(),
    {
      role: 'toolResult',
      toolCallId: 'call-1',
      toolName: 'calculate',
      content: [{ type: 'text', text: key }],
      details: { value: 6, token: key },
      isError: false,
      timestamp: 4,
      usage: emptyUsage(),
      durationMs: 4,
      nestedCalls: {
        calls: [
          { id: 'nested', name: 'query', arguments: { value: 1 }, status: 'ok', durationMs: 1 },
        ],
        complete: true,
      },
    },
  ];
  const result = projection.messages(messages);
  assert.deepEqual(
    result.map((x) => x.role),
    ['system', 'user', 'assistant', 'toolResult'],
  );
  assert.deepEqual(result[0].toolsAdded, messages[0].toolsAdded);
  assert.deepEqual(result[0].toolsRemoved, [{ name: 'old' }]);
  assert.deepEqual(result[0].sections, { instructions: '[REDACTED]', removed: null });
  assert.deepEqual(result[1].content, messages[1].content);
  assert.deepEqual(result[3].nestedCalls, messages[3].nestedCalls);
  assert.equal(JSON.stringify(result).includes(key), false);
});

test('all twelve pinned stream event variants retain their payload and redact secret strings', () => {
  const events = [
    { type: 'start', partial: assistant() },
    ...['text_start', 'thinking_start', 'toolcall_start'].map((type) => ({
      type,
      contentIndex: 0,
      partial: assistant(),
    })),
    ...['text_delta', 'thinking_delta', 'toolcall_delta'].map((type) => ({
      type,
      contentIndex: 0,
      delta: key,
      partial: assistant(),
    })),
    ...['text_end', 'thinking_end'].map((type) => ({
      type,
      contentIndex: 0,
      content: key,
      partial: assistant(),
    })),
    { type: 'toolcall_end', contentIndex: 0, toolCall: call(), partial: assistant() },
    { type: 'done', reason: 'stop', message: assistant() },
    {
      type: 'error',
      reason: 'error',
      error: { ...assistant(), stopReason: 'error', errorMessage: key },
    },
  ];
  assert.equal(events.length, 12);
  for (const event of events) {
    const result = projection.event({ ...event, providerMetadata: { retained: true } });
    assert.equal(result.type, event.type);
    assert.deepEqual(result.providerMetadata, { retained: true });
    assert.equal(JSON.stringify(result).includes(key), false);
  }
});

test('boolean JSON schemas become equivalent object forms only in projected provider declarations', () => {
  const source = [
    {
      role: 'system',
      content: '',
      timestamp: 1,
      toolsAdded: [
        { name: 'any', description: '', parameters: true, constrainedSampling: false },
        {
          name: 'none',
          description: '',
          parameters: false,
          constrainedSampling: { type: 'json_schema', strict: 'require' },
        },
      ],
    },
  ];
  const result = projection.messages(source);
  assert.deepEqual(
    result[0].toolsAdded.map((x) => x.parameters),
    [{}, { not: {} }],
  );
  assert.equal(source[0].toolsAdded[0].parameters, true);
  assert.equal(source[0].toolsAdded[1].parameters, false);
});

test('malformed protocol, non-finite usage and invalid optional fields fail without exposing input', () => {
  for (const value of [
    { ...assistant(), role: 'unexpected' },
    { ...assistant(), content: [key] },
    { ...assistant(), usage: { ...emptyUsage(), totalTokens: Infinity } },
    { ...assistant(), thinkingLevel: 'unknown' },
    { ...assistant(), deferred: { id: key } },
    {
      ...assistant(),
      diagnostics: [{ type: 'fixture', timestamp: 1, error: { message: key, code: {} } }],
    },
    { ...assistant(), content: [{ ...call(), arguments: [] }] },
  ])
    assert.throws(
      () => projection.assistant(value),
      (error) => error.code === 'INVALID_INPUT' && !error.message.includes(key),
    );
  assert.throws(() => projection.event({ type: 'done', reason: 'error', message: assistant() }), {
    code: 'INVALID_INPUT',
  });
  assert.throws(() => projection.messages([{ role: 'toolResult', content: [], timestamp: 1 }]), {
    code: 'INVALID_INPUT',
  });
});

test('cycles and excessive depth are refused before recursive protocol validation', () => {
  const cyclic = assistant();
  cyclic.extra = cyclic;
  assert.throws(() => projection.assistant(cyclic), { code: 'INVALID_INPUT' });
  let deep = {};
  for (let i = 0; i < 130; i++) deep = { child: deep };
  assert.throws(() => projection.assistant({ ...assistant(), extra: deep }), {
    code: 'INVALID_INPUT',
  });
});

test('empty credential text leaves ordinary strings intact while secret field names remain redacted', () => {
  const withoutKey = createNativeModelProjection('');
  assert.equal(withoutKey.text('ordinary text'), 'ordinary text');
  const result = withoutKey.assistant({
    ...assistant(),
    extra: { password: 'hidden', retained: 1 },
  });
  assert.deepEqual(result.extra, { password: '[REDACTED]', retained: 1 });
});
