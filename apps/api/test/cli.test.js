import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { parseCliArguments } from '../../../packages/contracts/src/cli.ts';
import { createCli } from '../src/cli.ts';
const cliPath = 'apps/trading-agent/cli.js';
function temporary(t) {
  const root = mkdtempSync(join(tmpdir(), 'typed-cli-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function fixture(overrides = {}) {
  const output = [];
  const errors = [];
  const exits = [];
  let creates = 0;
  const forbidden = () => {
    throw Error('Unrelated capability called');
  };
  const ports = {
    templatePath: 'config.example.json',
    createRuntime: () => {
      creates++;
      return forbidden();
    },
    startServer: forbidden,
    startLegacyServer: forbidden,
    launchNative: forbidden,
    migrate: forbidden,
    output: (text) => output.push(text),
    report: (error) => errors.push(error),
    setExitCode: (code) => exits.push(code),
    onStop: forbidden,
    ...overrides,
  };
  return { run: createCli(ports), output, errors, exits, creates: () => creates };
}

test('CLI keeps host defaults, paper semantics, empty scopes and verbatim native arguments without mutating caller input', () => {
  assert.deepEqual(parseCliArguments({ argv: [], homeEnv: 'environment-home' }), {
    command: 'serve',
    home: 'environment-home',
    port: 3100,
    localPaper: false,
    legacy: false,
  });
  const argv = [
    'native',
    '--home',
    'own',
    '--scopes',
    '',
    '--',
    '--model',
    'literal model',
    '--paper',
  ];
  // Empty option values remain invalid; an explicit comma grants no scopes.
  assert.throws(() => parseCliArguments({ argv }));
  argv[4] = ',';
  const before = [...argv];
  const native = parseCliArguments({ argv });
  assert.deepEqual(argv, before);
  assert.deepEqual(native.args, ['--model', 'literal model', '--paper']);
  assert.deepEqual(native.scopes, []);
  assert.equal(
    parseCliArguments({ argv: ['serve-legacy', '--paper', '--port', '0', '--no-open'] }).legacy,
    true,
  );
  assert.equal(parseCliArguments({ argv: ['tools', '--paper'] }).localPaper, true);
  assert.deepEqual(parseCliArguments({ argv: ['native', '--', '--version'] }).scopes, [
    'compute',
    'market',
    'predict',
    'resources',
  ]);
});

test('invalid host arguments fail before runtime or files exist, and CLI has no confirmation command', async (t) => {
  const home = join(temporary(t), 'uncreated');
  const f = fixture();
  for (const args of [
    ['serve', '--port', 'NaN'],
    ['serve', '--port', '65536'],
    ['serve', '--port', '-1'],
    ['tools', '--scopes', 'confirm'],
    ['run'],
    ['migrate'],
    ['confirm'],
    ['serve', '--unknown'],
    ['serve', '--home'],
  ]) {
    const argv = args.at(-1) === '--home' ? args : [...args, '--home', home];
    await assert.rejects(f.run({ argv }), (error) => typeof error.code === 'string');
  }
  assert.equal(f.creates(), 0);
  assert.equal(existsSync(home), false);
});

test('real CLI init is exclusive, doctor/tools preserve inventory, and native forwards official version', (t) => {
  const home = join(temporary(t), 'home');
  const run = (args) =>
    execFileSync(process.execPath, [cliPath, ...args, '--home', home], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  assert.match(run(['init']), /Created/);
  const bytes = readFileSync(join(home, 'config.json'));
  assert.equal(statSync(join(home, 'config.json')).mode & 0o777, 0o600);
  assert.throws(
    () => run(['init']),
    (error) => error.status === 1 && String(error.stderr).includes('CONFIG_EXISTS'),
  );
  const doctor = JSON.parse(run(['doctor']));
  assert.equal(doctor.operationCount, 122);
  assert.equal(doctor.runtime.harnessRequired, false);
  const tools = JSON.parse(run(['tools', '--scopes', 'compute,localRead,localWrite,shell']));
  assert.equal(tools.total, 14);
  assert.equal(tools.tradingTaskCount, 10);
  const version = execFileSync(
    process.execPath,
    [cliPath, 'native', '--home', home, '--', '--version'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  assert.match(version, /1\.6\.0/);
  assert.deepEqual(readFileSync(join(home, 'config.json')), bytes);
});

test('run keeps selected chat/scope, never infers confirmation, and closes after output validation failure', async () => {
  let closed = 0;
  let created = 0;
  let received;
  const runtime = {
    service: {
      conversations: {
        get: (id) => ({ id }),
        create: () => {
          created++;
          return { id: 'new' };
        },
      },
      sendChat: async (input) => {
        received = input;
        return { id: input.id, messages: [{ content: 'Only a draft' }] };
      },
    },
    close: async () => {
      closed++;
    },
  };
  const f = fixture({ createRuntime: async () => runtime });
  assert.equal(
    await f.run({ argv: ['run', '我确认', '买入', '--chat', 'existing', '--scopes', 'trade'] }),
    0,
  );
  assert.deepEqual(received, { id: 'existing', message: '我确认 买入', allowedScopes: ['trade'] });
  assert.equal(created, 0);
  assert.equal(closed, 1);
  assert.deepEqual(f.output, ['Only a draft', '\nConversation: existing']);
  runtime.service.sendChat = async () => ({ id: 'existing', messages: 'malformed' });
  await assert.rejects(f.run({ argv: ['run', 'Next question', '--chat', 'existing'] }));
  assert.equal(closed, 2);
});

test('native child exit code and exact args are preserved with unconditional runtime close', async () => {
  let closed = 0;
  let received;
  const runtime = {
    close: async () => {
      closed++;
    },
  };
  const f = fixture({
    createRuntime: async () => runtime,
    launchNative: async (input) => {
      received = input;
      return { code: 7 };
    },
  });
  assert.equal(
    await f.run({
      argv: [
        'native',
        '--scopes',
        'compute,resources',
        '--',
        '--model',
        'vendor/model',
        '--thinking',
        'high',
      ],
    }),
    7,
  );
  assert.deepEqual(received.args, ['--model', 'vendor/model', '--thinking', 'high']);
  assert.deepEqual(received.scopes, ['compute', 'resources']);
  assert.equal(received.runtime, runtime);
  assert.equal(closed, 1);
});

function server(close) {
  return {
    url: 'http://127.0.0.1/synthetic',
    runtime: {
      config: { execution: { mode: 'READ_ONLY' } },
      service: { capabilities: () => ({ brokerAccess: 'READ_ONLY' }) },
    },
    close,
  };
}

test('server signals coalesce shutdown and consume synchronous close failures', async () => {
  let stop;
  let closes = 0;
  let releases = 0;
  const failure = Error('synthetic close failure');
  const f = fixture({
    startServer: async () =>
      server(() => {
        closes++;
        throw failure;
      }),
    onStop: (callback) => {
      stop = callback;
      return () => {
        releases++;
      };
    },
  });
  assert.equal(await f.run({ argv: ['serve', '--port', '0'] }), 0);
  stop();
  stop();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(closes, 1);
  assert.equal(releases, 1);
  assert.deepEqual(f.errors, [failure]);
  assert.deepEqual(f.exits, [1]);
});

test('failed CLI signal binding closes its acquired server and reports both startup and cleanup failures', async () => {
  const startup = Error('signal binding');
  const cleanup = Error('close');
  let closes = 0;
  const f = fixture({
    startServer: async () =>
      server(async () => {
        closes++;
        throw cleanup;
      }),
    onStop: () => {
      throw startup;
    },
  });
  await assert.rejects(
    f.run({ argv: ['serve'] }),
    (error) =>
      error instanceof AggregateError && error.errors[0] === startup && error.errors[1] === cleanup,
  );
  assert.equal(closes, 1);
});

test('real default Hono CLI serves an isolated home and drains cleanly on SIGTERM', async (t) => {
  const home = join(temporary(t), 'home');
  const child = spawn(process.execPath, [cliPath, 'serve', '--home', home, '--port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGKILL');
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const closed = once(child, 'close');
  const url = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(Error('CLI listener startup timeout')), 15000);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', () => {
      clearTimeout(timer);
      reject(Error('CLI exited before listening: ' + stderr));
    });
    child.stdout.on('data', (chunk) => {
      out += chunk;
      const match = out.match(/Open: (http:\/\/127\.0\.0\.1:[0-9]+\/auth\?token=[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
  });
  const auth = await fetch(url, { redirect: 'manual' });
  assert.equal(auth.status, 303);
  assert.ok(auth.headers.get('set-cookie'));
  child.kill('SIGTERM');
  const [code, signal] = await closed;
  assert.equal(code, 0);
  assert.equal(signal, null);
});

test('legacy serving and explicit migration keep separate host ports without falling through to default server or model', async () => {
  let received;
  let stop;
  let closed = 0;
  const f = fixture({
    startLegacyServer: async (input) => {
      received = input;
      return server(async () => {
        closed++;
      });
    },
    onStop: (callback) => {
      stop = callback;
      return () => {};
    },
    migrate: async (input) => {
      received = input;
      return { status: 'copied', home: input.home };
    },
  });
  assert.equal(
    await f.run({
      argv: ['serve-legacy', '--home', 'synthetic-home', '--paper', '--port', '1234', '--no-open'],
    }),
    0,
  );
  assert.equal(received.port, 1234);
  assert.deepEqual(received.config, { execution: { mode: 'LOCAL_PAPER' } });
  stop();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(closed, 1);
  assert.equal(
    await f.run({
      argv: ['migrate', '--home', 'synthetic-home', '--from-harness', 'explicit-old-home'],
    }),
    0,
  );
  assert.equal(received.sourceHome, 'explicit-old-home');
  assert.equal(f.creates(), 0);
});
