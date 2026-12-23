import assert from 'node:assert/strict';
import test from 'node:test';
import {
  paperOptions,
  paperProfile,
  discoverPaper,
  checkSnapshot,
  activitySummary,
  openWorkbench,
} from './ibkr-paper-read.mjs';
import { DeploymentConfigurationSchema } from '../packages/contracts/src/deployment-config.ts';

const selected = 'DUT000001';
const gateway = 'https://localhost:5001/v1/api';
const session = { accounts: [selected], selectedAccount: selected, isPaper: true };
const selection = ['--check', '--selected-paper', '--port', '5001'];
test('explicit PAPER-only command rejects other protocols, ports, modes, and arbitrary arguments', () => {
  assert.deepEqual(paperOptions(selection), { mode: '--check', baseUrl: gateway });
  assert.equal(
    paperOptions(['--workbench', '--selected-paper']).baseUrl,
    'https://localhost:5000/v1/api',
  );
  for (const argv of [
    [],
    ['--check'],
    ['--workbench', '--live'],
    selection.concat('--execute'),
    ...['https://example.invalid', '-1', '0', '443', '99999', '5001/other', '5001@localhost'].map(
      (p) => [...selection.slice(0, 3), p],
    ),
  ])
    assert.throws(() => paperOptions(argv), { code: 'OPTIONS' });
  for (const base of [
    'http://localhost:5001/v1/api',
    'https://example.invalid:5001/v1/api',
    gateway + '?token=x',
  ])
    assert.throws(() => paperProfile(base, session));
});
test('temporary read profile pins only the selected account and never grants execution', () => {
  const config = DeploymentConfigurationSchema.parse(paperProfile(gateway, session));
  assert.equal(config.providers.ibkr.paperOnly, true);
  assert.deepEqual(config.providers.ibkr.accountIds, [selected]);
  assert.deepEqual(config.execution, { mode: 'READ_ONLY', ibkr: null });
  for (const k of ['orderMonitoring', 'strategyMonitoring', 'scheduler', 'pi'])
    assert.equal(config[k].enabled, false);
  assert.equal(config.computer.files.write, false);
  assert.equal(config.computer.shell.enabled, false);
  for (const patch of [
    { accounts: [selected, 'DU1'] },
    { isPaper: false },
    { isPaper: 'true' },
    { accounts: ['U123'], selectedAccount: 'U123' },
    { selectedAccount: 'DU1' },
  ])
    assert.throws(() => paperProfile(gateway, { ...session, ...patch }), {
      code: 'IBKR_PAPER_SESSION_REQUIRED',
    });
});
test('unauthorized, expired, conflicting, ambiguous, and overlong status responses stop before account discovery', async (t) => {
  let hits = 0;
  for (const response of [
    new Response(null, { status: 401 }),
    Response.json({ connected: true, authenticated: false }),
    Response.json({ connected: true, authenticated: true, competing: true }),
    Response.json({ connected: true, authenticated: true }),
    Response.json({ connected: true, authenticated: true, competing: 'false' }),
    new Response('{"connected":true,"authenticated":true,"authenticated":false}'),
    new Response(' '.repeat(65537)),
  ]) {
    const replace = t.mock.method(globalThis, 'fetch', async (url, init) => {
      hits++;
      assert.equal(url, gateway + '/iserver/auth/status');
      assert.equal(init.method, 'POST');
      assert.equal(init.redirect, 'error');
      return response;
    });
    await assert.rejects(discoverPaper(selection));
    replace.mock.restore();
  }
  assert.equal(hits, 7);
});
test('workbench and read check stop before any I/O if an execution setting is mixed into the temporary mode', async () => {
  const config = paperProfile(gateway, session);
  const bad = [
    { ...config, execution: { mode: 'IBKR_PAPER' } },
    { ...config, providers: { ibkr: { ...config.providers.ibkr, paperOnly: false } } },
    { ...config, pi: { enabled: true } },
    {
      ...config,
      providers: { ibkr: { ...config.providers.ibkr, baseUrl: 'http://localhost:5001/v1/api' } },
    },
  ];
  for (const candidate of bad) {
    await assert.rejects(checkSnapshot(candidate));
    await assert.rejects(openWorkbench(candidate));
  }
});

test('desktop coverage distinguishes unavailable, empty and dated rows without emitting holdings or account details', () => {
  const receivedAt = '2026-12-15T03:00:00Z';
  const row = {
    asOf: receivedAt,
    accountId: selected,
    symbol: 'PRIVATE',
    commission: '-123.45',
    currency: 'USD',
  };
  const sample = {
    environment: 'PAPER',
    accessMode: 'READ_ONLY',
    receivedAt,
    coverage: { positions: 'REPORTED_COMPLETE', executions: 'LIMITED', orders: 'UNAVAILABLE' },
    cash: [],
    funds: [],
    positions: [],
    orders: [],
    warnings: [],
    executions: [
      row,
      { ...row, asOf: null, commission: null },
      { ...row, asOf: '2026-12-16T03:00:00Z' },
    ],
  };
  const result = activitySummary(sample);
  assert.equal(result.positions, 0);
  assert.equal(result.datedPositions, 0);
  assert.equal(result.datedOrders, null);
  assert.equal(result.orders, null);
  assert.equal(result.trades, 3);
  assert.equal(result.datedTrades, 1);
  assert.equal(result.tradesWithCommission, 2);
  assert.doesNotMatch(JSON.stringify(result), /DUT|PRIVATE|123.45|2026-12-16/);
});
