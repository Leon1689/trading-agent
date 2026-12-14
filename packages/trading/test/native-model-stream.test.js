import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream';
import { createNativeModelStream } from '../../agent-runtime/src/native-model-stream.ts';
import {
  emptyUsage,
  PiRunError,
  redactCredential,
} from '../../agent-runtime/src/runtime-support.ts';

const model = { api: 'openai-completions', provider: 'openai', id: 'fixture', maxTokens: 32 };
const key = 'fixture-only-not-a-real-key';
const context = { messages: [{ role: 'user', content: 'question', timestamp: 1 }] };
const flush = () => new Promise((resolve) => setImmediate(resolve));
const message = (text = 'answer', stopReason = 'stop') => ({
  role: 'assistant',
  api: model.api,
  provider: model.provider,
  model: model.id,
  content: [{ type: 'text', text }],
  usage: emptyUsage(),
  stopReason,
  timestamp: 1,
});
function complete(text = 'answer') {
  const output = createAssistantMessageEventStream();
  const final = message(text);
  output.push({ type: 'done', reason: 'stop', message: final });
  output.end(final);
  return output;
}
function fixture(overrides = {}, settingOverrides = {}) {
  const controller = new AbortController();
  const requests = [];
  let failure;
  const settings = {
    maxMessages: 2,
    maxModelCalls: 2,
    maxTokens: 64,
    timeoutMs: 1234,
    ...settingOverrides,
  };
  const ports = {
    transport: (selected, request, options) => {
      requests.push({ model: selected, context: request, options });
      return complete(key);
    },
    projectContext: (input, sessionId) => ({
      ...input,
      systemPrompt: `request=${sessionId ?? 'none'}`,
    }),
    sanitizeEvent: (event) => redactCredential(event, key),
    sanitizeMessage: (value) => redactCredential(value, key),
    failure: () => failure,
    rememberFailure: (error) => {
      failure ??= error;
    },
    compactionEnabled: () => false,
    providerRetries: () => 3,
    ...overrides,
  };
  return {
    controller,
    requests,
    settings,
    ports,
    currentFailure: () => failure,
    runtime: createNativeModelStream(settings, key, controller.signal, ports),
  };
}

test('native stream forwards scoped context, strips ambient overrides and preserves configured budgets', async () => {
  const f = fixture();
  const original = structuredClone(context);
  const result = await f.runtime
    .stream(model, context, {
      sessionId: 'conversation',
      apiKey: 'untrusted-override',
      env: { OTHER_SECRET: 'hidden' },
      maxTokens: 9000,
      timeoutMs: 9999,
      maxRetries: 99,
      identity: { attribution: 'untrusted' },
    })
    .result();
  assert.equal(result.content[0].text, '[REDACTED]');
  assert.deepEqual(context, original);
  assert.equal(f.requests[0].context.systemPrompt, 'request=conversation');
  const options = f.requests[0].options;
  assert.equal(options.apiKey, key);
  assert.deepEqual(options.env, {});
  assert.deepEqual(options.identity, { attribution: null });
  assert.equal(options.maxTokens, 32);
  assert.equal(options.timeoutMs, 1234);
  assert.equal(options.maxRetries, 3);
  assert.equal(f.runtime.calls(), 1);
  assert.equal(getEventListeners(f.controller.signal, 'abort').length, 0);
});

test('one turn budget is immutable, counts provider attempts and latches context or model limits without dropping history', async () => {
  const f = fixture({}, { maxModelCalls: 1 });
  f.settings.maxModelCalls = 50;
  await f.runtime.stream(model, context).result();
  const limited = await f.runtime.stream(model, context).result();
  assert.equal(limited.stopReason, 'error');
  assert.equal(f.currentFailure().code, 'MODEL_CALL_LIMIT');
  assert.equal(f.runtime.calls(), 1);
  assert.equal(f.requests.length, 1);
  const long = { messages: [...context.messages, ...context.messages, ...context.messages] };
  const denied = fixture();
  await denied.runtime.stream(model, long).result();
  assert.equal(denied.currentFailure().code, 'CONTEXT_LIMIT');
  assert.equal(denied.runtime.calls(), 0);
  assert.equal(long.messages.length, 3);
  const enabled = fixture({ compactionEnabled: () => true });
  await enabled.runtime.stream(model, long).result();
  assert.equal(enabled.requests[0].context.messages.length, 3);
});

test('provider errors preserve only retry hints and do not latch a turn failure that disables native retry', async () => {
  for (const [raw, hint, reason] of [
    ['context length exceeded', 'context length exceeded', 'error'],
    ['429 rate limit', 'rate limit (429)', 'error'],
    ['timeout 503', 'server error (503)', 'error'],
    ['private provider diagnostic', 'provider request failed', 'error'],
    ['cancel private diagnostic', 'provider request failed', 'aborted'],
  ]) {
    const f = fixture({
      transport: () => {
        const out = createAssistantMessageEventStream();
        out.push({
          type: 'error',
          reason,
          error: { ...message('', reason), errorMessage: raw + key },
        });
        return out;
      },
    });
    const value = await f.runtime.stream(model, context).result();
    assert.equal(value.errorMessage, hint + '; details redacted');
    assert.equal(value.stopReason, reason);
    assert.equal(f.currentFailure(), undefined);
    assert.equal(getEventListeners(f.controller.signal, 'abort').length, 0);
  }
});

test('cancelling a pending transport settles immediately and removes listeners before the provider resolves', async () => {
  let resolveTransport;
  let sanitized = 0;
  const f = fixture({
    transport: () =>
      new Promise((resolve) => {
        resolveTransport = resolve;
      }),
    sanitizeEvent: (value) => {
      sanitized++;
      return value;
    },
  });
  const output = f.runtime.stream(model, context);
  assert.equal(getEventListeners(f.controller.signal, 'abort').length, 1);
  f.controller.abort();
  assert.equal((await output.result()).stopReason, 'aborted');
  assert.equal(getEventListeners(f.controller.signal, 'abort').length, 0);
  resolveTransport(complete('late secret'));
  await flush();
  assert.equal(sanitized, 0);
  assert.equal((await output.result()).stopReason, 'aborted');
});

test('cancellation during iteration emits one terminal error and discards late events and result callbacks', async () => {
  const upstream = createAssistantMessageEventStream();
  let sanitized = 0;
  const f = fixture({
    transport: () => upstream,
    sanitizeEvent: (value) => {
      sanitized++;
      return value;
    },
  });
  const output = f.runtime.stream(model, context);
  const events = [];
  const read = (async () => {
    for await (const event of output) events.push(event);
  })();
  await flush();
  f.controller.abort(new PiRunError('TIMEOUT', 'configured deadline', 504));
  await read;
  upstream.push({ type: 'done', reason: 'stop', message: message('late') });
  await flush();
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'error');
  assert.equal(events[0].error.errorMessage, 'configured deadline');
  assert.equal(sanitized, 0);
  assert.equal(getEventListeners(f.controller.signal, 'abort').length, 0);
});

test('a done event completes once without waiting on a broken result promise or retaining abort listeners', async () => {
  let resultCalls = 0;
  const f = fixture({
    transport: () => ({
      async *[Symbol.asyncIterator]() {
        yield { type: 'done', reason: 'stop', message: message('done') };
      },
      result: () => {
        resultCalls++;
        return new Promise(() => {});
      },
    }),
  });
  const output = f.runtime.stream(model, context);
  assert.equal((await output.result()).content[0].text, 'done');
  assert.equal(resultCalls, 0);
  assert.equal(getEventListeners(f.controller.signal, 'abort').length, 0);
  f.controller.abort();
  assert.equal((await output.result()).stopReason, 'stop');
});

test('projection, transport and sanitization failures expose no raw diagnostics or credentials', async () => {
  for (const stage of ['projectContext', 'transport', 'sanitizeEvent', 'sanitizeMessage']) {
    const bad = () => {
      throw Error('PRIVATE ' + key);
    };
    const f = fixture({
      ...(stage === 'sanitizeMessage'
        ? {
            transport: () => ({
              async *[Symbol.asyncIterator]() {},
              result: async () => message('final'),
            }),
          }
        : {}),
      [stage]: bad,
    });
    const result = await f.runtime.stream(model, context).result();
    assert.equal(result.errorMessage, 'provider transport failed; details redacted');
    assert.equal(result.stopReason, 'error');
    assert.equal(JSON.stringify(result).includes(key), false);
    assert.equal(getEventListeners(f.controller.signal, 'abort').length, 0);
  }
});

test('pre-aborted requests consume no model calls and request cancellation leaves the turn available', async () => {
  const f = fixture();
  const request = new AbortController();
  request.abort();
  assert.equal(
    (await f.runtime.stream(model, context, { signal: request.signal }).result()).stopReason,
    'aborted',
  );
  assert.equal(f.runtime.calls(), 0);
  assert.equal(f.requests.length, 0);
  assert.equal(f.controller.signal.aborted, false);
  assert.equal((await f.runtime.stream(model, context).result()).stopReason, 'stop');
});

test('thinking and text deltas retain their order and safe content before the final usage-bearing response', async () => {
  const f = fixture({
    transport: () => {
      const upstream = createAssistantMessageEventStream();
      const partial = message('answer');
      upstream.push({ type: 'start', partial });
      upstream.push({ type: 'thinking_delta', contentIndex: 0, delta: 'thought ' + key, partial });
      upstream.push({ type: 'text_delta', contentIndex: 0, delta: 'answer ' + key, partial });
      const final = {
        ...partial,
        usage: { ...emptyUsage(), input: 7, output: 3, totalTokens: 10 },
      };
      upstream.push({ type: 'done', reason: 'stop', message: final });
      return upstream;
    },
  });
  const output = f.runtime.stream(model, context);
  const events = [];
  for await (const event of output) events.push(event);
  assert.deepEqual(
    events.map((event) => event.type),
    ['start', 'thinking_delta', 'text_delta', 'done'],
  );
  assert.equal(events[1].delta, 'thought [REDACTED]');
  assert.equal(events[2].delta, 'answer [REDACTED]');
  assert.equal((await output.result()).usage.totalTokens, 10);
});
