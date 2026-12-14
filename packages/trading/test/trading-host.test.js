import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingService } from '../service.js';

function fixture(t, options = {}) {
  const home = mkdtempSync(join(tmpdir(), 'typed-trading-host-'));
  const service = new TradingService({ path: join(home, 'state.sqlite'), ...options });
  t.after(async () => {
    await service.close();
    rmSync(home, { recursive: true, force: true });
  });
  return service;
}

test('host validates all model grants before constructing its lazy task runtime', (t) => {
  const service = fixture(t);
  for (const scopes of [null, {}, 'compute', ['compute', 'approve'], [NaN], ['broker', 1]]) {
    assert.throws(() => service.modelTools(scopes), { code: 'INVALID_SCOPES' });
    assert.equal(service._taskRuntime, undefined);
  }
  assert.equal(
    service.modelTools(['compute', 'localRead', 'localWrite', 'shell', 'resources']).length,
    10,
  );
  assert.ok(service._taskRuntime);
  assert.equal(service.compatibility.operationNames.length, 122);
});

test('previously issued model tools recheck host closure before any run guard or business work', async (t) => {
  const service = fixture(t);
  let guards = 0;
  const tool = service
    .modelTools(['compute'], undefined, () => {
      guards++;
    })
    .find((item) => item.name === 'assess_position');
  assert.ok(tool);
  await service.close();
  const result = await tool.execute('after-close', { symbol: 'TEST' });
  assert.equal(result.isError, true);
  assert.equal(result.details.error.code, 'CLOSING');
  assert.equal(guards, 0);
});

test('a disconnected ledger is reported explicitly without using a stale captured resource', async (t) => {
  let reads = 0;
  const service = fixture(t, {
    ledger: {
      view: () => {
        reads++;
        return { revision: 0 };
      },
      read: () => ({}),
      change: () => assert.fail('No ledger mutation'),
    },
  });
  assert.equal((await service.execute('ledger.read')).revision, 0);
  service.ledger = null;
  await assert.rejects(service.execute('ledger.read'), { code: 'LEDGER_UNAVAILABLE', status: 503 });
  assert.equal(reads, 1);
});

test('typed host requires an explicit database path or caller-owned store', () => {
  assert.throws(() => new TradingService({}), { code: 'STORE_REQUIRED' });
});
