import assert from 'node:assert/strict';
import { createCompatibilityLifetime } from '../../application/src/compatibility-lifetime.ts';
import {
  createCompatibilityHttpHandler,
  trackCompatibilityRequest,
} from '../../infrastructure/src/compatibility-http.ts';
import { errorBody } from '../errors.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function exercise(stage, route) {
  const client = new AbortController();
  const events = [];
  const lifetime = createCompatibilityLifetime({
    closeService() {
      events.push('service');
    },
    closeLedger() {
      events.push('ledger');
    },
  });
  const handler = createCompatibilityHttpHandler({
    requestBytes: 256,
    bootstrap: () => ({}),
    locales: {},
    failure: errorBody,
    execute: async (operation, _, context) => {
      assert.equal(operation, 'probe');
      events.push('entered');
      await new Promise((resolve) =>
        context.signal.addEventListener('abort', resolve, { once: true }),
      );
      events.push('settled');
      context.signal.throwIfAborted();
    },
  });
  function start() {
    // Keep the response promise only. A local retained Request would hide the fault.
    const input = new Request('http://localhost/api/trading-workbench', {
      method: 'POST',
      duplex: 'half',
      signal: client.signal,
      body:
        stage === 'reading'
          ? new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode('{"operation":"probe"}'));
              },
              cancel() {
                events.push('cancelled');
              },
            })
          : '{"operation":"probe"}',
    });
    return route === 'direct'
      ? handler(input)
      : trackCompatibilityRequest(lifetime.state, handler, input);
  }
  const pending = start();
  await tick();
  assert.deepEqual(events, stage === 'reading' ? [] : ['entered']);
  for (let i = 0; i < 3; i++) {
    globalThis.gc();
    await tick();
  }
  const closing = route === 'shutdown' ? lifetime.close() : undefined;
  if (!closing) client.abort();
  const response = await pending;
  const result = await response.json();
  assert.equal(result.error.code, 'CANCELLED');
  assert.equal(response.status, 499);
  await (closing ?? lifetime.close());
  const beforeClose = stage === 'reading' ? ['cancelled'] : ['entered', 'settled'];
  assert.deepEqual(events, [...beforeClose, 'service', 'ledger']);
  assert.equal(lifetime.state.active.size, 0);
}
for (const stage of ['reading', 'executing']) {
  for (const route of ['direct', 'tracked', 'shutdown']) {
    await exercise(stage, route);
    console.log(stage + '-' + route);
  }
}
