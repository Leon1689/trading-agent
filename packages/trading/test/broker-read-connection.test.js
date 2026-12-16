import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../storage.js';
import { createBrokerReadConnectionAdapter } from '../../infrastructure/src/broker-read-connection-adapter.ts';
import { DeploymentConfigurationSchema } from '../../contracts/src/deployment-config.ts';
const human = { authority: 'HUMAN_UI', allowedScopes: ['broker'] };
const confirm = (revision) => ({ revision, humanReviewed: true });
const envelope = (ids = ['DU1']) => ({
  source: 'fixture',
  mode: 'synthetic',
  asOf: null,
  receivedAt: '2026-12-09T00:00:00.000Z',
  data: ids.map((accountId) => ({ accountId })),
  missing: ['synthetic_only'],
  accessMode: 'READ_ONLY',
});
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'broker-read-connection-'));
  const path = join(home, 'state.sqlite');
  const store = new TradingStore(path);
  const settings = DeploymentConfigurationSchema.parse({
    providers: { mode: 'synthetic', fixtures: { 'broker.accounts': [{ accountId: 'DU1' }] } },
  }).providers;
  let result = async () => envelope();
  const calls = [];
  const raw = {
    readAccountIds: () => ['DU1'],
    capabilities: () => ['unchanged'],
    request: async (operation, input, options) => {
      calls.push({ operation, input, signal: options.signal });
      return result(operation);
    },
  };
  const make = (database) =>
    createBrokerReadConnectionAdapter({
      store: database,
      raw,
      settings,
      now: () => Date.parse('2026-12-09T00:00:00Z'),
    });
  const adapter = make(store);
  t.after(() => {
    adapter.close();
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    path,
    store,
    settings,
    raw,
    adapter,
    make,
    calls,
    respond: (value) => {
      result = value;
    },
  };
}
test('disconnect persists across another store, denies new broker reads, preserves market reads and clears no business records', async (t) => {
  const f = fixture(t);
  f.store.put('tradeIntent', 'protected', { marker: 'unchanged' }, 0);
  f.store.put('approval', 'protected', { marker: 'unchanged' }, 0);
  assert.equal(f.adapter.control.read(human).status, 'ENABLED');
  const output = f.adapter.control.disconnect(confirm(0), human);
  assert.equal(output.status, 'DISCONNECTED');
  assert.equal(output.executionManagedSeparately, true);
  assert.equal(output.gatewayLoginRevoked, false);
  assert.deepEqual(f.adapter.providers.readAccountIds(), []);
  await assert.rejects(f.adapter.providers.request('broker.snapshot', {}, {}), {
    code: 'BROKER_READ_DISCONNECTED',
  });
  assert.equal(f.calls.length, 0);
  await f.adapter.providers.request('market.quote', {}, {});
  assert.equal(f.calls.length, 1);
  const other = new TradingStore(f.path);
  const restarted = f.make(other);
  try {
    assert.equal(restarted.control.read(human).status, 'DISCONNECTED');
    await assert.rejects(restarted.providers.request('broker.accounts', {}, {}), {
      code: 'BROKER_READ_DISCONNECTED',
    });
  } finally {
    restarted.close();
    other.close();
  }
  assert.equal(f.store.require('tradeIntent', 'protected').marker, 'unchanged');
  assert.equal(f.store.require('approval', 'protected').marker, 'unchanged');
  assert.deepEqual(f.adapter.providers.capabilities(), ['unchanged']);
});
test('in-flight reads ignoring abort cannot return after disconnect and reconnect ABA', async (t) => {
  const f = fixture(t);
  let resolve;
  f.respond(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const pending = f.adapter.providers.request('broker.accounts', {}, {});
  const rejected = assert.rejects(pending, { code: 'BROKER_CONNECTION_CHANGED' });
  f.adapter.control.disconnect(confirm(0), human);
  assert.equal(f.calls[0].signal.aborted, true);
  f.respond(async () => envelope());
  assert.equal((await f.adapter.control.connect(confirm(1), human)).revision, 2);
  resolve(envelope());
  await rejected;
  assert.equal((await f.adapter.providers.request('broker.accounts', {}, {})).source, 'fixture');
});
test('cross-store disconnect invalidates old responses even without local abort and prevents delayed probe from reconnecting', async (t) => {
  const f = fixture(t);
  const other = new TradingStore(f.path);
  const outside = f.make(other);
  try {
    let resolve;
    f.respond(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const pending = f.adapter.providers.request('broker.accounts', {}, {});
    outside.control.disconnect(confirm(0), human);
    assert.equal(f.calls[0].signal.aborted, false);
    resolve(envelope());
    await assert.rejects(pending, { code: 'BROKER_CONNECTION_CHANGED' });
    const probe = f.adapter.control.connect(confirm(1), human);
    outside.control.disconnect(confirm(1), human);
    resolve(envelope());
    await assert.rejects(probe, { code: 'BROKER_CONNECTION_CHANGED' });
    assert.equal(f.adapter.control.read(human).status, 'DISCONNECTED');
  } finally {
    outside.close();
    other.close();
  }
});
test('human scope, exact revision and confirmation are mandatory; failed probes never enable disconnected reads', async (t) => {
  const f = fixture(t);
  for (const context of [
    { authority: 'MODEL', allowedScopes: ['broker'] },
    { authority: 'HUMAN_UI', allowedScopes: [] },
  ]) {
    assert.throws(() => f.adapter.control.read(context), { code: 'BROKER_CONNECTION_SCOPE' });
    await assert.rejects(f.adapter.control.connect(confirm(0), context), {
      code: 'BROKER_CONNECTION_SCOPE',
    });
  }
  assert.throws(() => f.adapter.control.disconnect({ revision: 0, humanReviewed: false }, human), {
    code: 'CONFIRMATION_REQUIRED',
  });
  f.adapter.control.disconnect(confirm(0), human);
  await assert.rejects(f.adapter.control.connect(confirm(0), human), {
    code: 'BROKER_CONNECTION_CHANGED',
  });
  for (const response of [
    envelope(['OTHER']),
    envelope(['DU1', 'DU1']),
    { ...envelope(), mode: 'live' },
    { bad: true },
  ]) {
    f.respond(async () => response);
    await assert.rejects(f.adapter.control.connect(confirm(1), human), {
      code: 'BROKER_CONNECTION_IDENTITY',
    });
    assert.equal(f.adapter.control.read(human).status, 'DISCONNECTED');
  }
  f.respond(async () => {
    throw new Error('synthetic provider failure');
  });
  await assert.rejects(f.adapter.control.connect(confirm(1), human), /provider failure/);
  assert.equal(f.adapter.control.read(human).revision, 1);
  assert.equal(f.store.events(100).length, 1);
});
test('successful checks filter identities; configuration changes invalidate observations and pending responses', async (t) => {
  const f = fixture(t);
  f.respond(async () => envelope(['DU1', 'OTHER']));
  const connected = await f.adapter.control.connect(confirm(0), human);
  assert.deepEqual(connected.lastCheck.accountIds, ['DU1']);
  assert.equal(connected.lastCheck.checkedAt, '2026-12-09T00:00:00.000Z');
  assert.doesNotMatch(JSON.stringify(f.store.events(100)), /DU1|OTHER|fixture/);
  let resolve;
  f.respond(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const pending = f.adapter.providers.request('broker.accounts', {}, {});
  f.raw.readAccountIds = () => ['DU2'];
  assert.equal(f.adapter.control.read(human).lastCheck, null);
  resolve(envelope());
  await assert.rejects(pending, { code: 'BROKER_CONNECTION_CHANGED' });
});
test('audit failure rolls back disconnect, shutdown discards late data, and corrupt policies fail closed', async (t) => {
  const f = fixture(t);
  const append = f.store.append.bind(f.store);
  f.store.append = () => {
    throw new Error('synthetic audit failure');
  };
  assert.throws(() => f.adapter.control.disconnect(confirm(0), human), /audit failure/);
  assert.equal(f.adapter.control.read(human).revision, 0);
  f.store.append = append;
  let resolve;
  f.respond(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const pending = f.adapter.providers.request('broker.accounts', {}, {});
  f.adapter.close();
  resolve(envelope());
  await assert.rejects(pending);
  const fresh = f.make(f.store);
  try {
    f.store.put('brokerReadConnection', 'ibkr-read', { enabled: 'true', observation: null }, 0);
    await assert.rejects(fresh.providers.request('broker.accounts', {}, {}), {
      code: 'BROKER_CONNECTION_INVALID',
    });
  } finally {
    fresh.close();
  }
});

test('PAPER option reads are cancelled by a disconnect while SEC issuer lookup stays independent', async (t) => {
  const f = fixture(t);
  let release;
  let combined;
  let reads = 0;
  f.raw.ibkrOptions = async (_account, _query, signal) => {
    reads++;
    combined = signal;
    return new Promise((r) => {
      release = r;
    });
  };
  f.raw.secIssuer = async (symbol) => ({ symbol, cik: '0000012345' });
  const live = f.make(f.store);
  t.after(() => live.close());
  const pending = live.providers.ibkrOptions('DU1', { symbol: 'TEST' });
  const denied = assert.rejects(pending, { code: 'BROKER_CONNECTION_CHANGED' });
  live.control.disconnect(confirm(0), human);
  assert.equal(combined.aborted, true);
  release({ ignored: true });
  await denied;
  await assert.rejects(live.providers.ibkrOptions('DU1', { symbol: 'TEST' }), {
    code: 'BROKER_READ_DISCONNECTED',
  });
  assert.equal(reads, 1);
  assert.equal((await live.providers.secIssuer('TEST')).symbol, 'TEST');
});
