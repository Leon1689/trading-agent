import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import {
  addLocalDraft,
  orderHome,
  orderOptions,
  orderProfile,
  openOrderDesk,
} from './ibkr-paper-orders.mjs';
import { IbkrPaperGateway } from '../packages/infrastructure/src/ibkr-paper-gateway.ts';
import { IbkrPaperConfigurationSchema } from '../packages/contracts/src/deployment-config.ts';
const id = 'DUT000001';
const other = 'DUT000002';
const start = ['--authorize-selected-paper', '--port', '59999'];
const amend = [start[0], '--allow-price-change', ...start.slice(1)];
const draft = ['--buy-draft', 'TEST', '1001', '1', '10.25'];
const url = 'https://localhost:59999/v1/api';
test('PAPER orders require separate explicit startup and price changes remain independently disabled', () => {
  const r = orderProfile(start, id);
  assert.equal(r.execution.mode, 'IBKR_PAPER');
  assert.deepEqual(r.execution.ibkr, {
    baseUrl: url,
    environment: 'PAPER',
    accountIds: [id],
    requireSingleAccount: true,
  });
  assert.equal(r.providers.ibkr.paperOnly, true);
  assert.equal(r.execution.ibkr.conversionLimits, undefined);
  assert.deepEqual(orderProfile(amend, id).execution.ibkr.amendmentAccountIds, [id]);
  assert.equal(
    IbkrPaperConfigurationSchema.safeParse({ ...r.execution.ibkr, accountIds: [id, other] })
      .success,
    false,
  );
  for (const key of ['scheduler', 'pi', 'strategyMonitoring', 'orderMonitoring'])
    assert.equal(r[key].enabled, false);
  assert.equal(r.computer.shell.enabled || r.computer.files.read || r.computer.files.write, false);
  assert.throws(() => orderProfile(amend, 'U123'));
});
test('PAPER order command accepts only an explicit local port and an optional unsubmitted stock draft', () => {
  for (const args of [
    [],
    ['--selected-paper', '--port', '5001'],
    ['--check', ...start],
    [...start, '--submit'],
    [...start, '--allow-price-change'],
    [...start, '--open', '--open'],
    [...start, '--authorize-live'],
    [start[0], '--port', 'https://example.invalid/'],
    [start[0], '--port', '0'],
    [start[0], '--port', '5001/v1/api'],
  ])
    assert.throws(() => orderOptions(args));
  for (const [index, bad] of [
    [1, 'test'],
    [2, '0'],
    [2, '0001'],
    [3, '1.5'],
    [4, '10.005'],
    [4, '1e2'],
    [4, '0.00'],
    [4, '-1'],
  ]) {
    const d = [...draft];
    d[index] = bad;
    assert.throws(() => orderOptions([...start, ...d]));
  }
  const r = orderOptions([...amend, '--open', ...draft]);
  assert.equal(r.amend && r.open, true);
  assert.deepEqual(r.draft, {
    symbol: 'TEST',
    conid: 1001,
    quantity: 1,
    limitPrice: '10.25',
    side: 'BUY',
    positionEffect: 'OPEN',
    assetClass: 'STOCK',
    currency: 'USD',
    type: 'LIMIT',
    timeInForce: 'DAY',
    session: 'REGULAR',
  });
});
test('a local IBKR draft never prepares, submits or duplicates a previous order when reopened', () => {
  const rows = [];
  const service = {
    list: () => rows,
    upsert: ({ fields }, ctx) => {
      assert.equal(ctx.actor, 'model');
      const r = { mode: 'IBKR_PAPER', state: { kind: 'READY' }, fields };
      rows.push(r);
      return r;
    },
  };
  const arg = orderOptions([...start, ...draft]).draft;
  assert.equal(addLocalDraft(service, id, null), 'NONE');
  assert.equal(addLocalDraft(service, id, arg), 'CREATED');
  assert.equal(addLocalDraft(service, id, arg), 'RESUMED');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fields.accountId, id);
});
test('the dedicated IBKR order home preserves history across restart and excludes other accounts and custom configuration', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'order-lab-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = orderHome(root, id);
  assert.equal(orderHome(root, id), path);
  assert.ok(!path.includes(id));
  assert.notEqual(orderHome(root, other), path);
  writeFileSync(join(path, 'config.json'), '{}');
  assert.throws(() => orderHome(root, id), { code: 'HOME' });
  const nested = mkdtempSync(join(root, 'nested-'));
  symlinkSync(path, join(nested, '.trading-agent-ibkr-paper'));
  assert.throws(() => orderHome(nested, id), { code: 'HOME' });
});
test('IBKR order mode refuses LIVE, conflicting and multiple sessions before creating a workbench', async (t) => {
  let n = 0;
  const sessions = [
    { accounts: [id], selectedAccount: id, isPaper: false },
    { accounts: [id, other], selectedAccount: id, isPaper: true },
    { accounts: [id], selectedAccount: other, isPaper: true },
    { accounts: [id], selectedAccount: id },
  ];
  const state = { connected: true, authenticated: true, competing: false };
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const path = new URL(input).pathname;
    if (path.endsWith('/auth/status')) {
      assert.equal(options.method, 'POST');
      return Response.json(state);
    }
    assert.equal(options.method, 'GET');
    assert.equal(path, '/v1/api/iserver/accounts');
    return Response.json(sessions[n++]);
  });
  for (const _s of sessions)
    await assert.rejects(openOrderDesk(amend), { code: 'IBKR_PAPER_SESSION_REQUIRED' });
  state.competing = true;
  await assert.rejects(openOrderDesk(start), { code: 'LOGIN' });
  assert.equal(n, 4);
});
test('IBKR order mode keeps the one-account rule through preview and order refresh', async () => {
  const events = [];
  const gateway = new IbkrPaperGateway(orderProfile(amend, id).execution.ibkr, {
    pacing: false,
    fetchImpl: async (u, i) => {
      events.push([i.method, u.pathname]);
      return Response.json({ accounts: [id, other], selectedAccount: id, isPaper: true });
    },
  });
  const fields = { ...orderOptions([...start, ...draft]).draft, accountId: id };
  await assert.rejects(gateway.preview(fields, 'fixture'), { code: 'IBKR_PAPER_SESSION_REQUIRED' });
  await assert.rejects(gateway.find(fields, 'fixture', '901'), {
    code: 'IBKR_PAPER_SESSION_REQUIRED',
  });
  assert.deepEqual(events, [
    ['GET', '/v1/api/iserver/accounts'],
    ['GET', '/v1/api/iserver/accounts'],
  ]);
});
