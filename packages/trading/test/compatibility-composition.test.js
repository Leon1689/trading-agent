import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingService } from '../service.js';

function fixture(t, gateway = {}) {
  const home = mkdtempSync(join(tmpdir(), 'typed-compat-composition-'));
  const service = new TradingService({
    path: join(home, 'state.sqlite'),
    config: {
      execution: {
        mode: 'IBKR_PAPER',
        ibkr: {
          baseUrl: 'http://127.0.0.1:59999/v1/api',
          environment: 'PAPER',
          accountIds: ['DU1'],
        },
      },
    },
    gateway,
  });
  t.after(async () => {
    service.closing = false;
    await service.close();
    rmSync(home, { recursive: true, force: true });
  });
  return service;
}
const context = { actor: 'human', allowedScopes: ['trade'], traceId: 'legacy-fixture' };

test('typed legacy contract reads preserve symbols, query fields, signal and disabled-execution guard', async (t) => {
  const calls = [];
  const service = fixture(t, {
    search: async (...args) => {
      calls.push(['search', ...args]);
      return [{ conid: 1, symbol: 'TEST' }];
    },
    options: async (...args) => {
      calls.push(['options', ...args]);
      return { contracts: [] };
    },
    submit: () => assert.fail('Read capability must not submit'),
  });
  const signal = new AbortController().signal;
  const result = await service.execute('trade.search', { symbol: 'TEST' }, { ...context, signal });
  assert.equal(result[0].symbol, 'TEST');
  assert.deepEqual(calls[0], ['search', 'TEST', signal]);
  const input = {
    symbol: 'TEST',
    underlyingConid: 1,
    month: 'DEC26',
    right: 'CALL',
    strike: '100.00',
  };
  await service.execute('trade.optionContracts', input, { ...context, signal });
  assert.deepEqual(calls[1], ['options', input, signal]);
  service.config.execution.mode = 'READ_ONLY';
  await assert.rejects(service.execute('trade.search', { symbol: 'TEST' }, context), {
    code: 'EXECUTION_DISABLED',
  });
  assert.equal(calls.length, 2);
});

test('legacy monitor shapes are parsed while domain interval and version values are preserved', async (t) => {
  const service = fixture(t);
  const seen = [];
  t.mock.method(service.orderMonitor, 'watch', (input) => {
    seen.push(input);
    return { ...input };
  });
  t.mock.method(service.orderMonitor, 'status', (input = {}) => (input.id ? { id: input.id } : []));
  const input = { id: 'order-1', revision: 3, enabled: false, intervalMs: 15500 };
  assert.deepEqual(await service.execute('trade.watch', input, context), input);
  assert.deepEqual(seen, [input]);
  assert.deepEqual(await service.execute('trade.monitorStatus', {}, context), []);
  assert.deepEqual(await service.execute('trade.monitorStatus', { id: 'order-1' }, context), {
    id: 'order-1',
  });
  await assert.rejects(service.execute('trade.watch', { ...input, enabled: 'true' }, context));
  await assert.rejects(service.execute('trade.watch', input, { ...context, actor: 'model' }), {
    code: 'HUMAN_REQUIRED',
  });
  assert.equal(seen.length, 1);
});

test('typed compatibility composition keeps dynamic closing and human-only guards before callbacks', async (t) => {
  let reads = 0;
  let confirmations = 0;
  const service = fixture(t, {
    search: async () => {
      reads++;
      return [];
    },
  });
  t.mock.method(service.trades.application.human, 'confirm', () => {
    confirmations++;
    throw Error('Must not confirm');
  });
  service.closing = true;
  await assert.rejects(service.execute('trade.search', { symbol: 'TEST' }, context), {
    code: 'CLOSING',
  });
  service.closing = false;
  await assert.rejects(service.execute('trade.confirm', {}, { ...context, actor: 'model' }), {
    code: 'HUMAN_REQUIRED',
  });
  assert.deepEqual({ reads, confirmations }, { reads: 0, confirmations: 0 });
  assert.equal(service.compatibility.operationNames.length, 122);
  const names = service.modelTools(['compute']).map((tool) => tool.name);
  assert.equal(names.length, 10);
  assert.ok(names.every((name) => !/confirm|submit|approve/.test(name)));
});

test('read authority in the retained catalog cannot save research, create proposals, or mint human confirmations', async (t) => {
  const service = fixture(t);
  const earlier = [
    'market',
    'compute',
    'predict',
    'portfolio',
    'files',
    'ledger',
    'broker',
    'trade',
  ];
  const denied = (name, scopes, code = 'SCOPE_DENIED') =>
    assert.rejects(service.execute(name, {}, { actor: 'model', allowedScopes: scopes }), { code });
  for (const name of [
    'portfolio.save',
    'watchlist.add',
    'plan.draft',
    'report.save',
    'ledger.propose',
  ]) {
    await denied(name, earlier);
    await denied(name, ['researchWrite']);
  }
  await denied('ledger.approve', [...earlier, 'researchWrite'], 'UNKNOWN_OPERATION');
  for (const name of ['order.confirm', 'trade.confirm'])
    await denied(name, [...earlier, 'researchWrite'], 'HUMAN_REQUIRED');
  const saved = await service.execute(
    'report.save',
    { name: 'review.md', content: 'Independent authority' },
    { actor: 'model', allowedScopes: ['files', 'researchWrite'] },
  );
  assert.ok(saved.id);
  assert.equal(service.store.list('file').length, 1);
  assert.equal(service.store.list('tradeIntent').length, 0);
  assert.equal(service.store.list('order').length, 0);
  assert.equal(service.modelTools([...earlier, 'researchWrite']).length, 10);
});
