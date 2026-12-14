import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { enablePresentation, disablePresentation } from '../src/shared/pwa-registration.ts';
import { PRESENTATION_CACHE } from '../src/shared/pwa-cache-policy.ts';
const origin = 'http://127.0.0.1:4444';
test('the authenticated same-origin app manifest explicitly includes the browser session', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const manifest = html.match(/<link\b[^>]*\brel="manifest"[^>]*>/i)?.[0];
  assert.ok(manifest);
  assert.match(manifest, /\bhref="\/manifest\.webmanifest"/);
  assert.match(manifest, /\bcrossorigin="use-credentials"/);
});
test('PWA registration waits for shell installation and rejects a failed or stalled worker', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const outcome of ['installed', 'activated', 'redundant', 'timeout']) {
    const worker = Object.assign(new EventTarget(), {
      scriptURL: origin + '/service-worker.js',
      state: 'installing',
    });
    const workers = {
      getRegistration: async () => undefined,
      register: async () => ({ scope: origin + '/', installing: worker }),
    };
    let resolved = false;
    const ready = enablePresentation(workers, origin).then(() => {
      resolved = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(resolved, false, 'register() alone cannot guarantee successful installation');
    if (outcome === 'timeout') t.mock.timers.tick(30000);
    else {
      worker.state = outcome;
      worker.dispatchEvent(new Event('statechange'));
    }
    if (outcome === 'redundant' || outcome === 'timeout') await assert.rejects(ready);
    else {
      await ready;
      assert.equal(resolved, true);
    }
  }
});
test('explicit PWA enable/disable touches only the exact application worker and named static cache', async () => {
  const calls = [];
  const registration = {
    scope: origin + '/',
    active: { scriptURL: origin + '/service-worker.js' },
    unregister: async () => {
      calls.push('unregister');
      return true;
    },
  };
  const workers = {
    getRegistration: async () => registration,
    register: async (...args) => {
      calls.push(args);
      return registration;
    },
  };
  const storage = {
    delete: async (name) => {
      calls.push(name);
      return true;
    },
  };
  await enablePresentation(workers, origin);
  assert.deepEqual(calls[0], ['/service-worker.js', { type: 'classic', scope: '/' }]);
  await disablePresentation(workers, storage, origin);
  assert.deepEqual(calls.slice(1), ['unregister', PRESENTATION_CACHE]);
});
test('foreign worker ownership and failed unregister never clear unrelated caches or credentials', async () => {
  let deletes = 0;
  const storage = {
    delete: async () => {
      deletes++;
    },
  };
  for (const registration of [
    { scope: origin + '/', active: { scriptURL: origin + '/another-worker.js' } },
    { scope: origin + '/other/', active: { scriptURL: origin + '/service-worker.js' } },
    {
      scope: origin + '/',
      active: { scriptURL: origin + '/service-worker.js' },
      waiting: { scriptURL: origin + '/foreign.js' },
    },
  ]) {
    const workers = {
      getRegistration: async () => registration,
      register: () => assert.fail('Cannot replace foreign worker'),
    };
    await assert.rejects(enablePresentation(workers, origin));
    await assert.rejects(disablePresentation(workers, storage, origin));
  }
  await assert.rejects(
    disablePresentation(
      {
        getRegistration: async () => ({
          scope: origin + '/',
          active: { scriptURL: origin + '/service-worker.js' },
          unregister: async () => false,
        }),
      },
      storage,
      origin,
    ),
  );
  assert.equal(deletes, 0);
});
