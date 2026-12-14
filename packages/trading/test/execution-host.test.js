import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingService } from '../service.js';
import { TradeFlow } from '../trade-flow.js';
import { PaperExecution, moneyCents } from '../paper.js';

function fixture(t, config = {}) {
  const home = mkdtempSync(join(tmpdir(), 'execution-host-'));
  const service = new TradingService({ path: join(home, 'state.sqlite'), config });
  t.after(async () => {
    await service.close();
    rmSync(home, { recursive: true, force: true });
  });
  return service;
}

test('main host and legacy imports share the same execution classes without enabling writes', (t) => {
  const service = fixture(t);
  assert.ok(service.trades instanceof TradeFlow);
  assert.ok(service.paper instanceof PaperExecution);
  assert.throws(() => service.trades.enabled(), { code: 'EXECUTION_DISABLED' });
  assert.throws(() => service.paper.enabled(), { code: 'EXECUTION_DISABLED' });
  assert.equal(service.capabilities().brokerAccess, 'READ_ONLY');
  assert.deepEqual(service.store.list('tradeIntent'), []);
  assert.deepEqual(service.store.list('order'), []);
});

test('simulation methods keep their own bound closures and exact legacy configuration metadata', (t) => {
  const service = fixture(t, {
    execution: { mode: 'LOCAL_PAPER' },
    limits: { orderPreviewTtlMs: 43210 },
  });
  const { createAccount, account } = service.paper;
  assert.ok(Object.hasOwn(service.paper, 'createAccount'));
  const created = createAccount({
    name: 'Bound callback fixture',
    initialCash: '1234.56',
    currency: 'USD',
  });
  assert.equal(account(created.id).cash, '1234.56');
  assert.deepEqual(service.paper.config, {
    execution: { mode: 'LOCAL_PAPER' },
    limits: { orderPreviewTtlMs: 43210 },
  });
  assert.equal(moneyCents('1234.56'), 123456);
  assert.throws(() => moneyCents('1234.567'), { code: 'INVALID_MONEY' });
  assert.equal(service.modelTools(['compute']).length, 10);
  assert.deepEqual(service.store.list('order'), []);
});
