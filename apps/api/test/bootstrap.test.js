import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { startApiServer } from '../src/bootstrap.ts';

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'typed-server-bootstrap-'));
  const assetsRoot = join(home, 'web');
  await mkdir(assetsRoot);
  await writeFile(join(assetsRoot, 'index.html'), '<main>Isolated test build</main>');
  const runtime = await createStandaloneRuntime({
    home,
    config: {
      strategyMonitoring: { enabled: false },
      scheduler: { enabled: false },
      orderMonitoring: { enabled: false },
    },
  });
  let closed = false;
  let closeCalls = 0;
  let server;
  const settings = runtime.config;
  const host = {
    backgroundTick: async () => {
      throw Error('Disabled polling cannot run');
    },
    reportFailure: () => {
      throw Error('No background errors expected');
    },
    close: async () => {
      closeCalls++;
      closed = true;
      await runtime.close();
    },
  };
  const options = {
    ports: createApiPorts(runtime),
    host,
    assetsRoot,
    port: 0,
    settings: {
      limits: settings.limits,
      scheduler: settings.scheduler,
      orderMonitoring: settings.orderMonitoring,
      strategyMonitoring: settings.strategyMonitoring,
    },
  };
  t.after(async () => {
    if (server) await server.close().catch(() => undefined);
    if (!closed) await runtime.close();
    await rm(home, { recursive: true, force: true });
  });
  return {
    options,
    closeCalls: () => closeCalls,
    start: async (overrides = {}) => (server = await startApiServer({ ...options, ...overrides })),
  };
}

test('typed bootstrap binds only loopback, enforces browser authentication, and closes once', async (t) => {
  const f = await fixture(t);
  const server = await f.start();
  assert.match(server.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(server.server.address().address, '127.0.0.1');
  assert.equal((await fetch(server.origin + '/api/bootstrap')).status, 401);
  const login = await fetch(server.url, { redirect: 'manual' });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const bootstrap = await fetch(server.origin + '/api/bootstrap', { headers: { cookie } });
  assert.equal((await bootstrap.json()).data.toolInventory.tradingTaskCount, 10);
  const asset = await fetch(server.origin + '/', { headers: { cookie } });
  assert.match(await asset.text(), /Isolated test build/);
  assert.equal(asset.headers.get('cache-control'), 'no-store');
  assert.match(asset.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  await server.close();
  await server.close();
  assert.equal(f.closeCalls(), 1);
  assert.equal(server.server.listening, false);
});

test('concurrent close callers wait for the same host drain', async (t) => {
  const f = await fixture(t);
  let release;
  let entered;
  const draining = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const original = f.options.host.close;
  f.options.host.close = async () => {
    entered();
    await draining;
    await original();
  };
  const server = await f.start();
  const first = server.close();
  const second = server.close();
  assert.equal(first, second);
  await started;
  let finished = false;
  void second.then(() => {
    finished = true;
  });
  await Promise.resolve();
  assert.equal(finished, false);
  assert.equal(f.closeCalls(), 0);
  release();
  await Promise.all([first, second]);
  assert.equal(f.closeCalls(), 1);
});

test('listen failure releases only the failed host and leaves an existing server intact', async (t) => {
  const owner = await fixture(t);
  const listening = await owner.start();
  const failed = await fixture(t);
  await assert.rejects(failed.start({ port: Number(new URL(listening.origin).port) }), {
    code: 'EADDRINUSE',
  });
  assert.equal(failed.closeCalls(), 1);
  assert.equal(owner.closeCalls(), 0);
  assert.equal((await fetch(listening.origin + '/api/bootstrap')).status, 401);
});

test('missing frontend assets close the owned host before startup rejects', async (t) => {
  const f = await fixture(t);
  await assert.rejects(
    f.start({ assetsRoot: join(f.options.assetsRoot, 'missing') }),
    /Build the React application first/,
  );
  assert.equal(f.closeCalls(), 1);
});

test('listen and runtime settings are validated before a listener is opened', async (t) => {
  for (const overrides of [
    { port: 65536 },
    { sessionTtlMs: 0 },
    { settings: { unexpected: 'not permitted' } },
  ]) {
    const f = await fixture(t);
    await assert.rejects(f.start(overrides));
    assert.equal(f.closeCalls(), 1);
  }
});

test('shutdown failure is reported consistently to all callers after the host is released', async (t) => {
  const f = await fixture(t);
  const original = f.options.host.close;
  const failure = Error('cleanup failure');
  f.options.host.close = async () => {
    await original();
    throw failure;
  };
  const server = await f.start();
  const first = server.close();
  assert.equal(first, server.close());
  await assert.rejects(
    first,
    (error) => error instanceof AggregateError && error.errors.includes(failure),
  );
  assert.equal(f.closeCalls(), 1);
  assert.equal(server.server.listening, false);
});

test('a synchronous listener cleanup error still drains and releases the host', async (t) => {
  const f = await fixture(t);
  const server = await f.start();
  const failure = Error('idle connection cleanup failed');
  const closeListener = server.server.close.bind(server.server);
  const closeIdle = server.server.closeIdleConnections.bind(server.server);
  let insideListenerClose = false;
  server.server.close = (callback) => {
    insideListenerClose = true;
    try {
      return closeListener(callback);
    } finally {
      insideListenerClose = false;
    }
  };
  server.server.closeIdleConnections = () => {
    // Node's close() also calls this method internally; fail only the explicit post-close cleanup.
    if (insideListenerClose) return closeIdle();
    throw failure;
  };
  await assert.rejects(
    server.close(),
    (error) => error instanceof AggregateError && error.errors.includes(failure),
  );
  assert.equal(f.closeCalls(), 1);
  assert.equal(server.server.listening, false);
});

test('a real ephemeral web listener reserves its port across native processes until server shutdown', async (t) => {
  const { localTargetDenied } =
    await import('../../../packages/permissions/src/local-transport.ts');
  const { execFileSync } = await import('node:child_process');
  const f = await fixture(t);
  const server = await f.start();
  const port = server.server.address().port;
  const url = new URL('../../../packages/permissions/src/local-transport.ts', import.meta.url).href;
  const observe = () =>
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        'import {localTargetDenied} from ' +
          JSON.stringify(url) +
          ';process.stdout.write(String(localTargetDenied(' +
          port +
          ')))',
      ],
      { encoding: 'utf8', env: {} },
    ).trim();
  assert.equal(localTargetDenied(port), true);
  if (process.platform === 'darwin') assert.equal(observe(), 'true');
  assert.equal((await fetch(server.origin + '/api/session')).status, 401);
  await server.close();
  assert.equal(localTargetDenied(port), false);
  if (process.platform === 'darwin') assert.equal(observe(), 'false');
});

for (const reuse of [false, true]) {
  test(
    'closing the listener drains a partial ' +
      (reuse ? 'keep-alive' : 'initial') +
      ' header without a peer timeout',
    async (t) => {
      const { createConnection } = await import('node:net');
      const { once } = await import('node:events');
      const f = await fixture(t);
      const app = await f.start();
      const connected = once(app.server, 'connection');
      const peer = createConnection({ host: '127.0.0.1', port: app.server.address().port });
      peer.on('error', () => undefined);
      const [serverSocket] = await connected;
      let endedByTest = false;
      const timer = setTimeout(() => {
        endedByTest = true;
        peer.destroy();
      }, 3500);
      try {
        const received = once(serverSocket, 'data');
        let response = '';
        peer.on('data', (chunk) => {
          response += chunk.toString();
        });
        const disconnected = new Promise((resolve) => peer.once('close', resolve));
        const first = reuse
          ? 'GET /api/session HTTP/1.1\r\nHost: ' +
            new URL(app.origin).host +
            '\r\nConnection: keep-alive\r\n\r\n'
          : '';
        peer.write(first + 'POST /api/chats HTTP/1.1\r\nHo');
        await received;
        await app.close();
        await disconnected;
        assert.equal(endedByTest, false);
        assert.equal(f.closeCalls(), 1);
        if (reuse) {
          const [headers, body] = response.split('\r\n\r\n');
          assert.match(headers, /^HTTP\/1\.1 401 /);
          assert.equal(JSON.parse(body).error.code, 'AUTH_REQUIRED');
          assert.equal(Number(/content-length: (\d+)/i.exec(headers)[1]), Buffer.byteLength(body));
        } else assert.equal(response, '');
      } finally {
        clearTimeout(timer);
        peer.destroy();
      }
    },
  );
}

for (const disconnect of [false, true]) {
  test(
    'host keeps the application alive while ' +
      (disconnect ? 'a disconnected' : 'a connected') +
      ' service unwinds',
    async (t) => {
      const f = await fixture(t);
      const entered = Promise.withResolvers();
      const release = Promise.withResolvers();
      const order = [];
      const { ports, host } = f.options;
      const app = await f.start({
        ports: {
          ...ports,
          chats: {
            ...ports.chats,
            list: async (_, human) => {
              entered.resolve(human.signal);
              await release.promise;
              order.push('settled');
              return [];
            },
          },
        },
        host: {
          ...host,
          async close() {
            order.push('close');
            await host.close();
          },
        },
      });
      const login = await fetch(app.url, { redirect: 'manual' });
      const cookie = login.headers.get('set-cookie').split(';')[0];
      const controller = new AbortController();
      const pending = fetch(app.origin + '/api/chats', {
        headers: { cookie },
        signal: controller.signal,
      }).then(
        async (response) => ({ status: response.status, body: await response.json() }),
        (error) => ({ name: error.name }),
      );
      const signal = await Promise.race([
        entered.promise,
        pending.then((result) => {
          throw Error('Unexpected early response ' + JSON.stringify(result));
        }),
      ]);
      const revoked = signal.aborted
        ? Promise.resolve()
        : new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
      if (disconnect) controller.abort();
      const closing = app.close();
      try {
        await revoked;
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.deepEqual(order, []);
        assert.equal(f.closeCalls(), 0);
      } finally {
        release.resolve();
      }
      const result = await pending;
      if (disconnect) assert.equal(result.name, 'AbortError');
      else {
        assert.equal(result.status, 499);
        assert.equal(result.body.error.code, 'CANCELLED');
      }
      await closing;
      assert.deepEqual(order, ['settled', 'close']);
      assert.equal(f.closeCalls(), 1);
    },
  );
}
