import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream';
import { createTradingApi } from '../src/app.ts';
import { TradingStore } from '../../../packages/trading/storage.js';
import { TradingError, errorBody } from '../../../packages/trading/errors.js';
import { createFileService } from '../../../packages/infrastructure/src/file-adapters.ts';
import { createChatTurnService } from '../../../packages/trading/chat-turn-service.js';
import { createPiRunner } from '../../../packages/trading/pi-runtime.js';
import { TRADING_TASK_NAMES } from '../../../packages/contracts/src/trading-tasks.ts';

async function fixture(t, supportsImages = true) {
  const directory = mkdtempSync(join(tmpdir(), 'http-real-pi-images-'));
  const store = new TradingStore(join(directory, 'fixture.sqlite'));
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  store.put(
    'chat',
    'chat-1',
    {
      title: 'Image test',
      status: 'IDLE',
      messages: [],
      piMessages: [],
      events: [],
      pinned: false,
      archived: false,
    },
    0,
  );
  const fail = (...args) => new TradingError(...args);
  const files = createFileService({
    store,
    fail,
    limits: { imageBytes: 1024, textFileBytes: 4096 },
  });
  const seen = [];
  const model = {
    id: 'fixture-image',
    provider: 'fixture',
    name: 'Offline image fixture',
    api: 'openai-completions',
    input: ['text', 'image'],
    baseUrl: 'https://unused.invalid',
    contextWindow: 8192,
    maxTokens: 4096,
    reasoning: false,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
  const runner = createPiRunner(
    {
      enabled: true,
      provider: 'fixture',
      model: model.id,
      apiKeyEnv: 'FIXTURE_KEY',
      timeoutMs: 2000,
      maxToolCalls: 0,
      maxModelCalls: 1,
      maxTokens: 256,
      maxMessages: 100,
    },
    {
      env: { FIXTURE_KEY: 'offline-test-not-a-credential' },
      models: {
        getModel: () => model,
        streamSimple: (_model, context) => {
          seen.push(structuredClone(context));
          const stream = createAssistantMessageEventStream();
          const answer = {
            role: 'assistant',
            api: model.api,
            provider: model.provider,
            model: model.id,
            content: [{ type: 'text', text: 'Image received by the SDK fixture.' }],
            timestamp: Date.now(),
            stopReason: 'stop',
            usage: {
              input: 1,
              output: 1,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 2,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
          };
          queueMicrotask(() => {
            stream.push({ type: 'done', reason: 'stop', message: answer });
            stream.end(answer);
          });
          return stream;
        },
      },
    },
  );
  const turns = createChatTurnService({
    store,
    active: new Set(),
    settings: { enabled: true, supportsImages, timeoutMs: 2000 },
    now: Date.now,
    run: (input) => runner({ ...input, tools: [] }),
    importAttachment: (input) => files.import(input),
    fail,
    failure: errorBody,
  });
  const unavailable = () => {
    throw new Error('Unrelated capability must not be called');
  };
  const ports = {
    bootstrap: unavailable,
    chats: {
      list: unavailable,
      create: unavailable,
      get: unavailable,
      update: unavailable,
      recover: unavailable,
      send: (id, input, context) => turns.send({ id, ...input }, context.signal),
    },
    positions: { accounts: unavailable, brief: unavailable },
    inbox: { list: unavailable, read: unavailable },
    settings: { get: unavailable, update: unavailable },
    tasks: Object.fromEntries(TRADING_TASK_NAMES.map((name) => [name, unavailable])),
    orders: {
      list: unavailable,
      get: unavailable,
      create: unavailable,
      update: unavailable,
      prepare: unavailable,
      discard: unavailable,
      refresh: unavailable,
    },
    humanOrders: { review: unavailable, confirm: unavailable },
  };
  const origin = 'http://127.0.0.1:3100';
  const token = 'isolated-test-launch-image-token-longer-than-32';
  const app = createTradingApi({ ports, security: { origin, launchToken: token } });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw(`/auth?token=${token}`);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  return {
    seen,
    store,
    send: (input) =>
      raw('/api/chats/chat-1/messages', {
        method: 'POST',
        headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
        body: JSON.stringify(input),
      }),
  };
}
const png = {
  name: 'screenshot.png',
  mimeType: 'image/png',
  dataBase64:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD+UAAAAASUVORK5CYII=',
};

test('HTTP image turn traverses real file import and Pi SDK as an image block, without execution access', async (t) => {
  const f = await fixture(t);
  const response = await f.send({
    message: 'Read this screenshot',
    allowedScopes: ['files'],
    attachments: [png],
  });
  assert.equal(response.status, 200);
  const chat = (await response.json()).data;
  assert.equal(f.seen.length, 1);
  const user = f.seen[0].messages.find((message) => message.role === 'user');
  assert.deepEqual(
    user.content.find((item) => item.type === 'image'),
    { type: 'image', data: png.dataBase64, mimeType: 'image/png' },
  );
  assert.equal(chat.messages[0].attachments[0].name, png.name);
  assert.equal(JSON.stringify(chat).includes(png.dataBase64), false);
  assert.equal(f.store.list('file').length, 1);
  assert.deepEqual(f.store.list('order'), []);
});

test('missing image scope, unsupported model, and forged image bytes never reach the model', async (t) => {
  const f = await fixture(t);
  assert.equal(
    (await f.send({ message: 'Read', allowedScopes: ['compute'], attachments: [png] })).status,
    403,
  );
  assert.equal(
    (
      await f.send({
        message: 'Read',
        allowedScopes: ['files'],
        attachments: [{ ...png, dataBase64: 'ZmFrZQ==' }],
      })
    ).status,
    400,
  );
  assert.equal(f.seen.length, 0);
  assert.equal(f.store.list('file').length, 0);
  const noImages = await fixture(t, false);
  assert.equal(
    (await noImages.send({ message: 'Read', allowedScopes: ['files'], attachments: [png] })).status,
    400,
  );
  assert.equal(noImages.seen.length, 0);
});

test('GIF HTTP input reaches the SDK unchanged and rejects corrupt mixed batches before persistence', async (t) => {
  const f = await fixture(t);
  const gif = {
    name: 'small.gif',
    mimeType: 'image/gif',
    dataBase64: 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  };
  const invalid = await f.send({
    message: 'Read images',
    allowedScopes: ['files'],
    attachments: [gif, { ...gif, name: '../bad.gif' }],
  });
  assert.equal(invalid.status, 400);
  assert.equal(f.store.list('file').length, 0);
  assert.equal(f.seen.length, 0);
  const response = await f.send({
    message: 'Read GIF',
    allowedScopes: ['files'],
    attachments: [gif],
  });
  assert.equal(response.status, 200);
  const user = f.seen[0].messages.find((message) => message.role === 'user');
  assert.deepEqual(
    user.content.find((item) => item.type === 'image'),
    { type: 'image', data: gif.dataBase64, mimeType: 'image/gif' },
  );
  const record = f.store.list('file')[0];
  assert.equal(record.dataBase64, gif.dataBase64);
  assert.equal(JSON.stringify(await response.json()).includes(gif.dataBase64), false);
});
