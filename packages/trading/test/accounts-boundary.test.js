import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { createAccountServices } from '../account-services.js';

const envelope = () => ({
  source: 'ibkr-fixture',
  mode: 'synthetic',
  asOf: null,
  receivedAt: '2026-12-06T12:00:00Z',
  missing: [],
  data: { accountId: 'DU1', positions: [], cash: [], orders: null, executions: null },
});
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'account-read-'));
  const store = new TradingStore(join(directory, 'data.sqlite'));
  const state = {
    snapshot: envelope(),
    accounts: [
      { accountId: 'DU1', currency: 'USD' },
      { accountId: 'DU2', currency: 'EUR' },
    ],
    allowed: ['DU1'],
    calls: 0,
    wait: null,
  };
  const services = createAccountServices({
    store,
    listLimit: 200,
    allowedAccountIds: () => state.allowed,
    broker: {
      accounts: async () => {
        state.calls += 1;
        return { ...envelope(), data: state.accounts };
      },
      snapshot: async () => {
        state.calls += 1;
        if (state.wait) await state.wait;
        return state.snapshot;
      },
    },
    fail: (code, message, status) => new TradingError(code, message, status),
  });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, state, ...services };
}

test('read-only whitelist and scopes are checked before transport, independent of argument data', async (t) => {
  const f = fixture(t);
  assert.equal(f.accounts.store, undefined);
  assert.equal(f.accounts.submit, undefined);
  await assert.rejects(f.accounts.capture({ accountId: 'DU2' }), { code: 'ACCOUNT_SCOPE' });
  await assert.rejects(f.accounts.capture({ accountId: 'DU1' }, { allowedScopes: ['portfolio'] }), {
    code: 'SCOPE_DENIED',
  });
  assert.throws(() => f.accounts.capture({ accountId: 'DU1', allowedScopes: ['broker'] }), {
    code: 'INVALID_INPUT',
  });
  assert.equal(f.state.calls, 0);
  assert.deepEqual(
    (await f.accounts.list()).data.map((row) => row.accountId),
    ['DU1'],
  );
  f.state.accounts.push({ accountId: 'DU1', currency: 'USD' });
  await assert.rejects(f.accounts.list(), { code: 'ACCOUNT_IDENTITY' });
});

test('source mode, finite JSON and provider timestamps must be explicit before saving evidence', async (t) => {
  const f = fixture(t);
  for (const patch of [
    { mode: undefined },
    { mode: 'test' },
    { source: '' },
    { receivedAt: undefined },
    { asOf: 'yesterday' },
    { data: { ...envelope().data, positions: [{ marketValue: Infinity }] } },
  ]) {
    f.state.snapshot = { ...envelope(), ...patch };
    await assert.rejects(f.accounts.capture({ accountId: 'DU1' }), {
      code: 'SNAPSHOT_SOURCE_INVALID',
    });
  }
  assert.deepEqual(f.store.list('snapshot'), []);
  assert.deepEqual(f.store.list('tradeIntent'), []);
});

test('nested foreign-account evidence is rejected even when envelope account matches', async (t) => {
  const f = fixture(t);
  for (const key of ['positions', 'cash', 'orders', 'executions']) {
    f.state.snapshot = envelope();
    f.state.snapshot.data[key] = [{ accountId: 'DU2' }];
    await assert.rejects(f.accounts.capture({ accountId: 'DU1' }), { code: 'ACCOUNT_MISMATCH' });
  }
  assert.deepEqual(f.store.list('snapshot'), []);
});

test('immutable capture retains raw details and unknown availability without upgrading completeness', async (t) => {
  const f = fixture(t);
  f.state.snapshot.data.positions = [
    {
      instrumentId: '1',
      quantity: '2.5',
      currency: 'USD',
      marketValue: null,
      raw: { contractDescription: 'Source bytes as fields' },
    },
  ];
  const snapshot = await f.accounts.capture({ accountId: 'DU1' });
  assert.deepEqual(snapshot.data, f.state.snapshot.data);
  assert.equal(snapshot.inputAuthority, 'SYNTHETIC_FIXTURE');
  assert.equal(snapshot.quality.complete, false);
  assert.equal(snapshot.strategyLedgerUpdated, false);
  assert.equal(snapshot.asOf, null);
  assert.deepEqual(f.accounts.getSnapshot({ id: snapshot.id, accountId: 'DU1' }), snapshot);
  assert.equal(f.accounts.listSnapshots()[0].data, undefined);
  assert.throws(() => f.accounts.getSnapshot({ id: snapshot.id, accountId: 'DU2' }), {
    code: 'ACCOUNT_MISMATCH',
  });
});

test('old incomplete provenance stays UNKNOWN on read without rewriting the historical record', (t) => {
  const f = fixture(t);
  const row = f.store.put(
    'snapshot',
    'legacy',
    { immutable: true, data: envelope().data, inputAuthority: 'BROKER_REPORTED' },
    0,
  );
  const before = f.store.require('snapshot', row.id);
  const projected = f.accounts.getSnapshot({ id: row.id });
  assert.equal(projected.accountId, 'DU1');
  assert.equal(projected.mode, 'unknown');
  assert.equal(projected.inputAuthority, 'UNKNOWN');
  assert.equal(projected.receivedAt, null);
  assert(projected.missing.includes('snapshot_source_authority_unknown'));
  assert.deepEqual(f.store.require('snapshot', row.id), before);
});

test('cancelled or revoked work cannot persist late provider success', async (t) => {
  const f = fixture(t);
  let release;
  f.state.wait = new Promise((resolve) => {
    release = resolve;
  });
  let stale = false;
  const pending = f.accounts.capture(
    { accountId: 'DU1' },
    {
      allowedScopes: ['broker'],
      assertCurrent: () => {
        if (stale) throw new TradingError('STALE_RUN', 'Stopped');
      },
    },
  );
  stale = true;
  release();
  await assert.rejects(pending, { code: 'STALE_RUN' });
  assert.deepEqual(f.store.list('snapshot'), []);
  f.state.wait = null;
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(f.accounts.capture({ accountId: 'DU1' }, { signal: controller.signal }), {
    name: 'AbortError',
  });
});

test('holdings reports retain private source scopes and cannot be read through portfolio-only context', (t) => {
  const f = fixture(t);
  const row = f.store.put(
    'holdingsReport',
    'report',
    {
      orderSubmitted: false,
      content: 'private',
      accountId: 'DU1',
      requiredScopes: ['broker', 'portfolio', 'market', 'files'],
    },
    0,
  );
  assert.throws(
    () => f.holdingsReports.get(row.id, { actor: 'model', allowedScopes: ['portfolio'] }),
    { code: 'SCOPE_DENIED' },
  );
  assert.deepEqual(
    f.holdingsReports.list(
      {},
      { actor: 'model', allowedScopes: ['broker', 'portfolio', 'market'] },
    ),
    [],
  );
  assert.equal(f.holdingsReports.get(row.id).content, 'private');
  assert.equal(f.store.require('holdingsReport', row.id).revision, row.revision);
});

test('historical snapshots without cash remain readable without inventing an empty or zero balance', (t) => {
  const f = fixture(t);
  const { cash: _cash, ...payload } = envelope().data;
  const saved = f.store.put(
    'snapshot',
    'old-no-cash',
    { immutable: true, accountId: 'DU1', mode: 'synthetic', source: 'old-fixture', data: payload },
    0,
  );
  const projected = f.accounts.getSnapshot({ id: saved.id });
  assert.equal(projected.data.cash, undefined);
  assert(projected.missing.includes('cash_unavailable_in_historical_snapshot'));
  assert.equal(projected.quality.complete, false);
  assert.deepEqual(f.store.require('snapshot', saved.id), saved);
  f.state.snapshot.data = payload;
  return assert.rejects(f.accounts.capture({ accountId: 'DU1' }), {
    code: 'SNAPSHOT_SOURCE_INVALID',
  });
});

test('revoking an account hides saved snapshot metadata and rejects historical reads without deleting evidence', async (t) => {
  const f = fixture(t);
  const snapshot = await f.accounts.capture({ accountId: 'DU1' });
  const before = f.store.require('snapshot', snapshot.id);
  f.state.allowed = [];
  assert.deepEqual(f.accounts.listSnapshots(), []);
  assert.throws(() => f.accounts.getSnapshot({ id: snapshot.id }), { code: 'ACCOUNT_SCOPE' });
  await assert.rejects(
    f.accounts.snapshot(
      { accountId: 'DU1', snapshotId: snapshot.id },
      {
        actor: 'model',
        allowedScopes: ['broker', 'portfolio'],
      },
    ),
    { code: 'ACCOUNT_SCOPE' },
  );
  assert.deepEqual(f.store.require('snapshot', snapshot.id), before);
  assert.equal(f.state.calls, 1);
  f.state.allowed = ['DU1'];
  assert.equal(f.accounts.getSnapshot({ id: snapshot.id }).id, snapshot.id);
});

test('report account grants remain current for direct and legacy identities; unknown or conflicting identities fail closed', (t) => {
  const f = fixture(t);
  const add = (id, value) =>
    f.store.put(
      'holdingsReport',
      id,
      { requiredScopes: ['broker', 'portfolio', 'market'], ...value },
      0,
    );
  add('new', { accountId: 'DU1', snapshotId: 's1' });
  add('old', { holdings: { accountId: 'DU1', snapshotId: 's2' } });
  add('unknown', { content: 'legacy unknown ownership' });
  add('mixed', { accountId: 'DU1', holdings: { accountId: 'DU2' } });
  assert.equal(f.holdingsReports.get('new').accountId, 'DU1');
  assert.equal(f.holdingsReports.get('old').holdings.accountId, 'DU1');
  assert.equal(f.holdingsReports.list().length, 2);
  assert.throws(() => f.holdingsReports.get('unknown'), { code: 'REPORT_ACCOUNT_UNKNOWN' });
  assert.throws(() => f.holdingsReports.get('mixed'), { code: 'REPORT_ACCOUNT_UNKNOWN' });
  f.state.allowed = [];
  assert.deepEqual(f.holdingsReports.list(), []);
  assert.throws(() => f.holdingsReports.get('old'), { code: 'ACCOUNT_SCOPE' });
  assert.equal(f.store.list('holdingsReport').length, 4);
});
