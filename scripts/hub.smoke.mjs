import { withHubLaunch } from './isolated-server.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { freePort, privateHop, origin, login } from './phone-fixture.mjs';

import { randomUUID } from 'node:crypto';
import { hubOptions, hubDesk, inspectHub, readPhoneConfig } from './hub.mjs';
import { deepSeekProfile, deepSeekOptions, validateDesk } from './deepseek-workbench.mjs';
import { resolveConfig } from '../packages/trading/config.js';

const root = fileURLToPath(new URL('..', import.meta.url));

function freshHome(t) {
  const home = mkdtempSync(join(tmpdir(), 'trading agent 使用者-'));
  const prev = process.env.HOME;
  process.env.HOME = home;
  assert.equal(homedir(), home);
  t.after(() => {
    if (prev === undefined) delete process.env.HOME;
    else process.env.HOME = prev;
    rmSync(home, { recursive: true, force: true });
  });
  return home;
}
test('the Hub starts as a local workbench with no credentials and refuses implicit broker execution or untrusted mobile hosts', async () => {
  const before = inspectHub();
  assert.equal(before.dependencies, true);
  assert.equal(before.nodeReady, true);
  assert.equal(hubOptions([]).profile, 'local');
  for (const bad of [
    ['--key'],
    ['--live'],
    ['--mobile', '--mobile'],
    ['--broker'],
    ['research', '--port', '5000'],
    ['paper-orders'],
    ['paper-research'],
    ['paper-read', '--authorize-selected-paper'],
    ['paper-read', '--allow-price-change'],
    ['paper-orders', '--allow-price-change'],
    ['paper-orders', '--authorize-selected-paper', '--allow-price-change', '--mobile'],
    ['paper-research', '--authorize-selected-paper', '--allow-price-change'],
    ['--port', '5001'],
    ['local', '--keychain'],
  ])
    assert.throws(() => hubOptions(bad));
  assert.equal(
    hubOptions(['paper-orders', '--authorize-selected-paper', '--port', '5000']).port,
    '5000',
  );
  assert.equal(hubOptions(['paper-read', '--port', '5071']).mobile, false);
  assert.equal(
    hubOptions(['paper-orders', '--authorize-selected-paper', '--allow-price-change']).amend,
    true,
  );
  assert.equal(hubOptions(['paper-orders', '--authorize-selected-paper']).amend, false);
  const opts = deepSeekOptions(['--paper', '--port', '5071']);
  const config = resolveConfig(deepSeekProfile('DU1', opts.gatewayPort));
  validateDesk(config, 'DU1', '5071');
  assert.throws(() => validateDesk(config, 'DU1', '5001'));
  assert.throws(() => deepSeekOptions(['--paper', '--port', '5001', '--port', '9999']));
  await assert.rejects(readPhoneConfig({}));
  await assert.rejects(
    readPhoneConfig({
      TRADING_MOBILE_ORIGIN: 'http://desk.example.ts.net',
      TRADING_MOBILE_USER: login,
    }),
  );
});
async function authenticate(url) {
  const { origin, hostname } = new URL(url);
  assert.equal(hostname, '127.0.0.1');
  const r = await fetch(url, { redirect: 'manual' });
  assert.equal(r.status, 303);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const get = (path) => fetch(origin + path, { headers: { cookie } });
  const csrf = (await (await get('/api/session')).json()).data.csrfToken;
  return {
    origin,
    cookie,
    get,
    post: (path, body) =>
      fetch(origin + path, {
        method: 'POST',
        headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
        body: JSON.stringify(body),
      }),
  };
}
test('two fresh homes use separate sessions and journals, retain their own chats on restart and default to offline', async (t) => {
  const a = freshHome(t);
  const key = 'offline-fixture-' + randomUUID();
  process.env.DEEPSEEK_API_KEY = key;
  const noContact = [];
  const net = fetch;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (new URL(url).hostname !== '127.0.0.1') {
      noContact.push('unexpected');
      throw new Error('No remote access allowed');
    }
    return net(url, init);
  });
  const run = spawnSync(process.execPath, ['scripts/hub.mjs', '--check'], {
    cwd: root,
    env: { HOME: a, PATH: process.env.PATH, DEEPSEEK_API_KEY: key },
    encoding: 'utf8',
    timeout: 20000,
  });
  assert.equal(run.status, 0);
  assert.ok(!run.stdout.includes(key));
  assert.ok(!existsSync(join(a, '.trading-agent-local')));
  const symbol = 'fixture-' + randomUUID();
  async function launch(home, title, oldCookie) {
    process.env.HOME = home;
    const desk = await hubDesk(['local']);
    try {
      const login = await authenticate(desk.url);
      assert.equal(desk.runtime.config.pi.enabled, false);
      assert.equal(desk.runtime.config.execution.mode, 'READ_ONLY');
      assert.equal(desk.runtime.config.providers.ibkr, undefined);
      assert.equal(desk.runtime.personalJournal, true);
      assert.equal(statSync(join(home, '.trading-agent-local')).mode & 0o077, 0);
      if (oldCookie)
        assert.equal(
          (await fetch(login.origin + '/api/session', { headers: { cookie: oldCookie } })).status,
          401,
        );
      assert.equal((await (await login.get('/api/human/mobile')).json()).data.enabled, false);
      if (title) assert.equal((await login.post('/api/chats', { title })).status, 201);
      const list = (await (await login.get('/api/chats')).json()).data;
      assert.deepEqual(
        list.map((c) => c.title),
        home === a ? [symbol] : [],
      );
      return login.cookie;
    } finally {
      await desk.close();
    }
  }
  const b = mkdtempSync(join(a, 'second user '));
  const first = await launch(a, symbol);
  const second = await launch(b, null, first);
  await launch(a, null, second);
  for (const f of readdirSync(a, { recursive: true, withFileTypes: true }))
    if (f.isFile()) assert.ok(!readFileSync(join(f.parentPath, f.name)).includes(key));
  assert.deepEqual(noContact, []);
});
test('Hub adds only the private mobile listener when explicitly requested, never proxies the main desktop API', async (t) => {
  freshHome(t);
  const port = await freePort();
  Object.assign(process.env, {
    TRADING_MOBILE_USER: login,
    TRADING_MOBILE_ORIGIN: origin,
    TRADING_MOBILE_PORT: String(port),
  });
  const desk = await hubDesk(['local', '--mobile']);
  try {
    const local = await authenticate(desk.url);
    const admin = (await (await local.get('/api/human/mobile')).json()).data;
    assert.equal(admin.enabled, true);
    assert.equal(admin.ledger, true);
    assert.equal(admin.model, false);
    assert.equal((await privateHop(port, '/api/session', { method: 'GET' })).status, 404);
    assert.equal(
      (await privateHop(port, '/phone/state', { headers: { 'tailscale-user-login': 'wrong' } }))
        .status,
      403,
    );
    assert.equal(
      (await privateHop(port, '/phone/state', { headers: { host: 'localhost' } })).status,
      403,
    );
    const entry = await privateHop(port, '/', { method: 'GET' });
    assert.equal(entry.status, 200);
    assert.match(entry.body.toString(), /私人工作台/);
    const start = await privateHop(port, '/phone/request');
    assert.equal(start.status, 200);
    const { code } = JSON.parse(start.body);
    const cookie = start.headers['set-cookie'][0].split(';')[0];
    const linked = await local.post('/api/human/mobile/link', {
      selection: { accountId: null, revision: 0 },
      code,
      hours: 1,
      questions: 1,
      permissions: { research: false, costs: true },
    });
    assert.equal(linked.status, 200);
    const state = await privateHop(port, '/phone/state', { headers: { cookie } });
    assert.equal(JSON.parse(state.body).state, 'LINKED');
    const report = await privateHop(port, '/phone/costs', { headers: { cookie } });
    assert.equal(report.status, 200);
    assert.equal(JSON.parse(report.body).scope, 'LOCAL_ONLY');
    assert.equal((await local.post('/api/logout', {})).status, 200);
    const revoked = await privateHop(port, '/phone/costs', { headers: { cookie } });
    assert.equal(revoked.status, 403);
  } finally {
    await desk.close();
  }
  await assert.rejects(privateHop(port, '/phone/state'));
});

test(
  'the documented Hub entry builds, serves a personal workbench and shuts down without any model or broker configuration',
  { timeout: 120000 },
  async (t) => {
    const home = freshHome(t);
    const environment = { HOME: home, PATH: process.env.PATH, TMPDIR: home, LANG: 'en_US.UTF-8' };
    await withHubLaunch(environment, async (url) => {
      const desk = await authenticate(url.href);
      const shell = await desk.get('/');
      assert.equal(shell.status, 200);
      assert.match(await shell.text(), /trading agent/);
      assert.equal((await (await desk.get('/api/human/mobile')).json()).data.enabled, false);
      assert.equal((await (await desk.get('/api/human/iphone-alerts')).json()).data.state, 'OFF');
      assert.deepEqual((await (await desk.get('/api/chats')).json()).data, []);
      assert.equal(statSync(join(home, '.trading-agent-local')).mode & 0o077, 0);
      assert.equal(existsSync(join(home, '.trading-agent-research')), false);
      assert.equal(existsSync(join(home, '.trading-agent-ibkr-paper')), false);
    });
  },
);

function selfStatus() {
  return {
    BackendState: 'Running',
    Self: { UserID: 9, Online: true, DNSName: 'desk.example.ts.net.' },
    User: { 9: { ID: 9, LoginName: login } },
    CurrentTailnet: { MagicDNSEnabled: true, MagicDNSSuffix: 'example.ts.net' },
    CertDomains: ['desk.example.ts.net'],
  };
}
test('Tailscale lookup is explicit, reads only local status and returns a minimal phone configuration', async () => {
  const { readTailscalePhone } = await import('./hub.mjs');
  assert.equal(hubOptions([]).tailscale, false);
  assert.equal(hubOptions(['research', '--tailscale', '--keychain']).tailscale, true);
  for (const flags of [
    ['--mobile', '--tailscale'],
    ['--tailscale', '--tailscale'],
    ['paper-orders', '--authorize-selected-paper', '--tailscale'],
    ['paper-research', '--tailscale', '--check'],
    ['paper-read', '--tailscale'],
  ])
    assert.throws(() => hubOptions(flags));
  const seen = [];
  const query = async (path, args, options) => {
    seen.push({ path, args, env: Object.keys(options.env).sort() });
    return { stdout: Buffer.from(JSON.stringify(selfStatus())) };
  };
  assert.deepEqual(await readTailscalePhone({}, query, 'darwin'), { origin, login, port: 4119 });
  assert.deepEqual(seen, [
    {
      path: '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
      args: ['status', '--json', '--peers=false'],
      env: ['HOME', 'PATH'],
    },
  ]);
  for (const input of [
    { TRADING_MOBILE_USER: login },
    { TRADING_MOBILE_ORIGIN: origin },
    { TRADING_MOBILE_PORT: '5001' },
    { TRADING_MOBILE_PORT: '65536' },
  ])
    await assert.rejects(readTailscalePhone(input, query, 'darwin'));
  assert.equal(seen.length, 1);
  const custom = await readTailscalePhone({ TRADING_MOBILE_PORT: '4123' }, query, 'linux');
  assert.equal(custom.port, 4123);
  assert.equal(seen[1].path, '/usr/bin/tailscale');
  const clientError = new Error('never show an identity, URL or the original stderr');
  await assert.rejects(
    readTailscalePhone(
      {},
      async () => {
        throw clientError;
      },
      'linux',
    ),
    { message: 'TAILSCALE_CLIENT' },
  );
});
test('Tailscale lookup accepts only the current untagged owner and the exact HTTPS name, without guessing a user ID', async () => {
  const { readTailscalePhone } = await import('./hub.mjs');
  const read = (source) =>
    readTailscalePhone({}, async () => ({ stdout: Buffer.from(source) }), 'darwin');
  for (const change of [
    (x) => (x.BackendState = 'NeedsLogin'),
    (x) => (x.Self.Online = false),
    (x) => (x.Self.Expired = true),
    (x) => (x.Self.Tags = ['tag:machine']),
    (x) => (x.Self.UserID = 0),
    (x) => (x.User[9].ID = 8),
    (x) => (x.User[9].LoginName = 'tagged-devices'),
    (x) => (x.User[9].LoginName = 'invalid\naddress'),
    (x) => delete x.User,
    (x) => (x.CurrentTailnet.MagicDNSEnabled = false),
    (x) => (x.CurrentTailnet.MagicDNSSuffix = 'wrong.ts.net'),
    (x) => delete x.CertDomains,
    (x) => (x.CertDomains = ['other.example.ts.net']),
    (x) => (x.CertDomains = null),
    (x) => (x.Self.DNSName = 'desk.example.ts.net.evil.'),
    (x) => (x.Self.DNSName = 'other.example.ts.net.'),
    (x) => {
      x.Self.DNSName = 'desk.example.ts.net:5001';
      x.CertDomains = [x.Self.DNSName];
    },
    (x) => (x.Self.AltSharerUserID = 12),
  ]) {
    const status = selfStatus();
    change(status);
    await assert.rejects(read(JSON.stringify(status)), (error) =>
      /^TAILSCALE_(?:STATUS|HTTPS)$/.test(error.message),
    );
  }
  const source = JSON.stringify(selfStatus());
  await assert.rejects(
    read(source.replace('"LoginName"', '"LoginName":"other@invalid","LoginName"')),
  );
  await assert.rejects(read('{bad json'));
  const big = source.replaceAll('9', '10999999999999999');
  assert.deepEqual(await read(big), { origin, login, port: 4119 });
  await assert.rejects(read(big.replace('"ID":10999999999999999', '"ID":11000000000000000')));
});

test('desktop PAPER launch reaches the isolated workbench only after a scoped choice, without drafting or executing', async (t) => {
  const home = freshHome(t);
  const { existsSync } = await import('node:fs');
  const { launchDesktop, validateOrigin } = await import('./ibkr-desktop.mjs');
  const getLocal = globalThis.fetch;
  const calls = [];
  const account = 'DUT000001';
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    if (url.protocol === 'http:' && url.hostname === '127.0.0.1') return getLocal(input, init);
    assert.equal(url.origin, 'https://localhost:59999');
    const path = url.pathname.slice('/v1/api'.length);
    calls.push([init.method, path]);
    if (path === '/iserver/auth/status')
      return Response.json({ authenticated: true, connected: true, competing: false });
    if (path === '/iserver/accounts')
      return Response.json({ accounts: [account], selectedAccount: account, isPaper: true });
    assert.fail('Unexpected upstream route');
  });
  const request = JSON.stringify({
    mode: 'ORDERS',
    port: '59999',
    authorizeSelectedPaper: true,
    allowPriceChange: true,
    conversion: {
      authorizeUsdConversion: true,
      target: 'EUR',
      maxDailyDebit: '30.01',
      feeReserve: '1.10',
      keepCash: '2.00',
    },
  });
  const history = join(home, '.trading-agent-ibkr-paper');
  await assert.rejects(
    launchDesktop(request, async () => false),
    { code: 'DECLINED' },
  );
  assert.equal(existsSync(history), false);
  for (const [plan, writable] of [
    [JSON.stringify({ mode: 'READ_ONLY', port: '59999' }), false],
    [request, true],
  ]) {
    let reviewed = 0;
    const { desk } = await launchDesktop(plan, async (msg) => {
      reviewed++;
      assert.match(msg, /30\.01/);
      assert.ok(!msg.includes(account));
      return true;
    });
    try {
      assert.equal(reviewed, writable ? 1 : 0);
      assert.equal(existsSync(history), writable);
      validateOrigin(desk.url);
      const current = await authenticate(desk.url);
      const session = await current.get('/api/session');
      assert.equal(session.status, 200);
      if (writable) assert.equal(desk.draft, 'NONE');
    } finally {
      await desk.close();
    }
  }
  assert.deepEqual(
    calls,
    Array.from({ length: 4 }, () => [
      ['POST', '/iserver/auth/status'],
      ['GET', '/iserver/accounts'],
    ]).flat(),
  );
});
