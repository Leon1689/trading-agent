import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDictation,
  appendDictation,
  recognitionFactory,
} from '../src/features/voice/dictation.ts';
import { startReading } from '../src/features/voice/read-aloud.ts';
import { cacheablePresentation } from '../src/shared/pwa-cache-policy.ts';

function fixture(t) {
  const states = [];
  const sessions = [];
  const controller = createDictation(
    () => {
      const session = {
        start() {
          this.onstart?.();
        },
        stop() {
          this.stopped = true;
        },
        abort() {
          this.aborted = true;
        },
      };
      sessions.push(session);
      return session;
    },
    (state) => states.push(state),
  );
  t.after(() => controller.dispose());
  return { controller, states, sessions };
}
const result = (text, final) => ({ isFinal: final, 0: { transcript: text } });
test('dictation preserves symbols/numbers, does not duplicate repeated results or send a draft', (t) => {
  const { controller, states, sessions } = fixture(t);
  controller.start('en-US');
  const session = sessions[0];
  assert.equal(session.lang, 'en-US');
  assert.equal(session.continuous, false);
  session.onresult({ results: [result('Buy AAPL 2 at 10.50', true), result('maybe', false)] });
  session.onresult({
    results: [result('Buy AAPL 2 at 10.50', true), result('no order approval', true)],
  });
  controller.stop();
  assert.equal(session.stopped, true);
  session.onend();
  assert.equal(states.at(-1).phase, 'FINAL');
  assert.equal(states.at(-1).text, 'Buy AAPL 2 at 10.50 no order approval');
  assert.equal(states.at(-1).interim, '');
  assert.equal(
    appendDictation('Existing draft', states.at(-1).text),
    'Existing draft\nBuy AAPL 2 at 10.50 no order approval',
  );
});
test('dictation abort detaches callbacks and ignores already queued results across sessions', (t) => {
  const { controller, states, sessions } = fixture(t);
  controller.start('zh-CN');
  const old = sessions[0];
  const late = old.onresult;
  controller.cancel();
  assert.equal(old.aborted, true);
  assert.equal(old.onresult, null);
  controller.start('zh-TW');
  late({ results: [result('stale secret', true)] });
  assert.equal(states.at(-1).text, '');
  controller.dispose();
  const count = states.length;
  late({ results: [result('late', true)] });
  controller.start('en-US');
  assert.equal(states.length, count);
  assert.equal(sessions.length, 2);
});
test('dictation respects the full text limit and never promotes interim-only speech', (t) => {
  const { controller, states, sessions } = fixture(t);
  controller.start('en-US');
  const text = 'x'.repeat(19997);
  sessions[0].onresult({ results: [result(text, true), result('42', true)] });
  sessions[0].onend();
  assert.equal(states.at(-1).phase, 'FINAL');
  assert.equal(appendDictation('', states.at(-1).text), text + ' 42');
  controller.start('en-US');
  sessions[1].onresult({ results: [result(text, true), result('422', true)] });
  assert.equal(states.at(-1).phase, 'ERROR');
  controller.start('en-US');
  sessions[2].onresult({ results: [result('unconfirmed order', false)] });
  sessions[2].onend();
  assert.equal(states.at(-1).phase, 'ERROR');
  assert.match(states.at(-1).error, /未识别到语音/);
  assert.equal(states.at(-1).text, '');
  assert.equal(states.at(-1).interim, '');
  controller.start('zh-CN');
  sessions[3].onerror({ error: 'constructor' });
  assert.match(states.at(-1).error, /语音识别未完成/);
});
test('a missing stop callback aborts promptly, keeping only finals and detaching late results', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { controller, states, sessions } = fixture(t);
  controller.start('zh-CN');
  sessions[0].onresult({ results: [result('TEST', true), result('unconfirmed', false)] });
  const late = sessions[0].onresult;
  controller.stop();
  t.mock.timers.tick(4999);
  assert.equal(states.at(-1).phase, 'STOPPING');
  t.mock.timers.tick(1);
  assert.equal(sessions[0].aborted, true);
  assert.equal(states.at(-1).phase, 'ERROR');
  assert.equal(states.at(-1).text, 'TEST');
  assert.equal(states.at(-1).interim, '');
  late({ results: [result('late', true)] });
  assert.equal(states.at(-1).text, 'TEST');
  controller.start('zh-TW');
  controller.stop();
  sessions[1].onresult({ results: [result('final', true)] });
  sessions[1].onend();
  t.mock.timers.tick(60000);
  assert.equal(states.at(-1).phase, 'FINAL');
  assert.equal(states.at(-1).text, 'final');
  assert.equal(sessions[1].aborted, undefined);
});
test('dictation handles browser denial, malformed/oversized results, unsupported language and draft overflow', (t) => {
  const { controller, states, sessions } = fixture(t);
  controller.start('zh-CN');
  sessions[0].onerror({ error: 'not-allowed' });
  assert.equal(states.at(-1).phase, 'ERROR');
  assert.match(states.at(-1).error, /许可/);
  controller.start('zh-CN');
  sessions[1].onresult({ results: [result('x'.repeat(20001), true)] });
  assert.equal(sessions[1].aborted, true);
  assert.equal(states.at(-1).phase, 'ERROR');
  controller.start('zh-CN');
  sessions[2].onresult({ results: { length: Infinity } });
  assert.equal(states.at(-1).phase, 'ERROR');
  controller.start('xx');
  assert.equal(sessions.length, 3);
  assert.throws(() => appendDictation('x'.repeat(20000), 'a'), /20000/);
  assert.throws(() => appendDictation('draft', ' '), /未识别/);
  assert.equal(recognitionFactory({}), null);
  assert.equal(recognitionFactory({ webkitSpeechRecognition: class {} })() instanceof Object, true);
});
test('read aloud speaks only the chosen text, stops previous ownership and ignores late callbacks', () => {
  const events = [];
  const states = [];
  const engine = {
    speaking: false,
    pending: false,
    speak(value) {
      events.push(value.text);
    },
    cancel() {
      events.push('cancel');
    },
  };
  const first = { text: 'AAPL 10.50', onend: null, onerror: null };
  const stopFirst = startReading(engine, first, (state) => states.push(state));
  const late = first.onend;
  const second = { text: 'Only this message', onend: null, onerror: null };
  const stopSecond = startReading(engine, second, (state) => states.push(state));
  late();
  stopFirst();
  assert.deepEqual(events, ['AAPL 10.50', 'cancel', 'Only this message']);
  stopSecond();
  stopSecond();
  assert.equal(events.filter((item) => item === 'cancel').length, 2);
  assert.deepEqual(states, ['READING', 'STOPPED', 'READING', 'STOPPED']);
});
test('read aloud handles failure and rejects concurrent browser speech or oversized text', () => {
  const states = [];
  let cancellations = 0;
  const engine = {
    speaking: false,
    pending: false,
    speak() {
      throw Error('fixture');
    },
    cancel() {
      cancellations++;
    },
  };
  const stop = startReading(engine, { text: 'test' }, (state) => states.push(state));
  stop();
  assert.deepEqual(states, ['READING', 'ERROR']);
  assert.equal(cancellations, 1);
  assert.throws(
    () => startReading({ ...engine, speaking: true }, { text: 'test' }, () => {}),
    /已有/,
  );
  assert.throws(() => startReading(engine, { text: 'x'.repeat(20001) }, () => {}), /20000/);
});
test('PWA policy never caches API/authentication/private paths, queries, cross-origin or mutations', () => {
  const origin = 'http://127.0.0.1:3100';
  for (const path of [
    '/',
    '/index.html',
    '/icon.svg',
    '/manifest.webmanifest',
    '/assets/app-abc123.js',
    '/assets/app-abc.css',
  ])
    assert.equal(cacheablePresentation({ url: origin + path, method: 'GET' }, origin), true, path);
  for (const path of [
    '/api/accounts',
    '/api/chats',
    '/auth',
    '/auth?token=secret',
    '/index.html?token=secret',
    '/assets/account.json',
    '/assets/nested/private.js',
    '/service-worker.js',
    '/download.csv',
    '/assets/../auth',
  ])
    assert.equal(cacheablePresentation({ url: origin + path, method: 'GET' }, origin), false, path);
  assert.equal(cacheablePresentation({ url: origin + '/', method: 'POST' }, origin), false);
  assert.equal(
    cacheablePresentation(
      { url: 'https://outside.example/assets/app-x.js', method: 'GET' },
      origin,
    ),
    false,
  );
});

test('actual service worker bypasses private routes, caches only static resources and survives storage failure', async (t) => {
  const originals = new Map(
    ['self', 'caches', 'fetch'].map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ]),
  );
  t.after(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  const handlers = new Map();
  const stored = new Map();
  const fetched = [];
  let offline = false;
  let storageFails = false;
  let writeFails = false;
  let cacheExists = false;
  const origin = 'http://127.0.0.1:3100';
  const key = (value) => new URL(typeof value === 'string' ? value : value.url, origin).href;
  Object.defineProperty(globalThis, 'self', {
    configurable: true,
    value: { location: { origin }, addEventListener: (type, fn) => handlers.set(type, fn) },
  });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async (input, options) => {
      fetched.push({ url: key(input), options });
      if (offline) throw Error('offline');
      return new Response('static presentation');
    },
  });
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: {
      has: async () => cacheExists,
      open: async () => {
        if (storageFails) throw Error('storage denied');
        cacheExists = true;
        return {
          put: async (input, response) => {
            if (writeFails) throw Error('quota');
            stored.set(key(input), response);
          },
          match: async (input) => stored.get(key(input))?.clone(),
        };
      },
    },
  });
  await import('../src/pwa-worker.ts');
  let installed;
  handlers.get('install')({
    waitUntil(work) {
      installed = work;
    },
  });
  await installed;
  assert.equal(stored.size, 3);
  const handle = (path) => {
    let response;
    handlers.get('fetch')({
      request: new Request(origin + path),
      respondWith(value) {
        response = value;
      },
    });
    return response;
  };
  assert.equal(handle('/api/chats'), undefined);
  assert.equal(handle('/auth?token=private'), undefined);
  assert.equal(await (await handle('/assets/app-test.js')).text(), 'static presentation');
  assert.ok(fetched.every((item) => item.options.credentials === 'same-origin'));
  assert.ok(fetched.every((item) => item.options.redirect === 'error'));
  assert.ok([...stored.keys()].every((url) => !/api\/|auth|token/.test(url)));
  offline = true;
  assert.equal(await (await handle('/')).text(), 'static presentation');
  assert.equal((await handle('/assets/missing.js')).status, 503);
  offline = false;
  writeFails = true;
  assert.equal((await handle('/assets/new.js')).status, 200);
  storageFails = true;
  assert.equal((await handle('/assets/denied-cache.js')).status, 200);
  storageFails = false;
  writeFails = false;
  stored.clear();
  cacheExists = false;
  assert.equal((await handle('/icon.svg')).status, 200);
  assert.equal(
    cacheExists,
    false,
    'a tab still controlled after unregister must not recreate the cache',
  );
  assert.equal(stored.size, 0);
});

test('dictation expires after sixty seconds and releases recording with only final text', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { controller, sessions, states } = fixture(t);
  controller.start('zh-CN');
  sessions[0].onresult({ results: [result('TEST 100', true), result('pending', false)] });
  const late = sessions[0].onresult;
  t.mock.timers.tick(60000);
  assert.equal(sessions[0].aborted, true);
  assert.equal(states.at(-1).phase, 'FINAL');
  assert.equal(states.at(-1).text, 'TEST 100');
  assert.match(states.at(-1).error, /60秒/);
  late({ results: [result('late input', true)] });
  assert.equal(states.at(-1).text, 'TEST 100');
  controller.start('zh-CN');
  sessions[1].onresult({ results: [result('temporary', false)] });
  t.mock.timers.tick(60000);
  assert.equal(states.at(-1).phase, 'ERROR');
  assert.equal(states.at(-1).text, '');
  assert.equal(states.at(-1).interim, '');
  assert.equal(sessions[1].aborted, true);
});

test('a single final utterance completes once even when the browser does not signal end', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { controller, sessions, states } = fixture(t);
  controller.start('zh-CN');
  const current = sessions[0];
  const end = current.onend;
  current.onresult({ results: [result('first', true)] });
  t.mock.timers.tick(1000);
  current.onresult({ results: [result('updated', true)] });
  t.mock.timers.tick(1199);
  assert.equal(states.filter((s) => s.phase === 'FINAL').length, 0);
  t.mock.timers.tick(1);
  end();
  t.mock.timers.tick(61000);
  assert.deepEqual(
    states.filter((s) => s.phase === 'FINAL').map((s) => s.text),
    ['updated'],
  );
  assert.equal(current.aborted, true);
});

for (const order of ['before', 'after', 'at deadline']) {
  test('manual stop preserves one complete result without end, final ' + order + ' stop', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { controller, sessions, states } = fixture(t);
    controller.start('zh-CN');
    const current = sessions[0];
    const end = current.onend;
    const late = current.onresult;
    const deliver = () =>
      current.onresult({ results: [result('上一句', true), result('最后一句', true)] });
    if (order === 'before') deliver();
    controller.stop();
    if (order === 'at deadline') t.mock.timers.tick(4900);
    if (order !== 'before') deliver();
    t.mock.timers.tick(1200);
    assert.equal(states.at(-1).phase, 'FINAL');
    assert.equal(current.aborted, true);
    late({ results: [result('迟到的第二份', true)] });
    end();
    t.mock.timers.tick(61000);
    assert.deepEqual(
      states.filter((s) => s.phase === 'FINAL').map((s) => s.text),
      ['上一句 最后一句'],
    );
  });
}
test('a manual stop cannot accept cancelled text, interim text or an explicit permission failure', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { controller, sessions, states } = fixture(t);
  for (const change of ['cancel', 'interim', 'error', 'dispose']) {
    controller.start('zh-CN');
    const current = sessions.at(-1);
    controller.stop();
    current.onresult({ results: [result('第一段', true)] });
    t.mock.timers.tick(1100);
    if (change === 'cancel') controller.cancel();
    if (change === 'interim') current.onresult({ results: [result('还没说完', false)] });
    if (change === 'error') current.onerror({ error: 'not-allowed' });
    if (change === 'dispose') controller.dispose();
    t.mock.timers.tick(61000);
    assert.ok(current.aborted);
  }
  assert.equal(states.filter((x) => x.phase === 'FINAL').length, 0);
});
