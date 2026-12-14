import test from 'node:test';
import assert from 'node:assert/strict';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import {
  assessSnapshotConsolidation,
  snapshotInstant,
} from '../../domain/src/snapshot-consolidation.ts';
import { PortfolioSnapshotDataSchema } from '../../contracts/src/portfolio-snapshot.ts';
const at = '2026-12-11T00:00:00Z';
const snapshot = (id = 'DU1') => ({
  id: 'fixed-' + id,
  accountId: id,
  immutable: true,
  source: 'synthetic-explicit',
  mode: 'synthetic',
  environment: 'PAPER',
  asOf: at,
  receivedAt: at,
  missing: [],
  data: {
    accountId: id,
    positions: [
      {
        instrumentId: '1',
        symbol: 'SYN',
        currency: 'USD',
        quantity: '2',
        marketValue: '123.4500',
        sourceMetadata: { original: 'keep' },
      },
    ],
    cash: [{ currency: 'USD', cash: '100.0000', semantic: 'source-raw' }],
    coverage: { positionsComplete: true },
  },
});
async function run(values, input = {}) {
  const tasks = createTradingTasks({
    now: () => Date.parse(at),
    createId: () => 'synthetic-task',
    accounts: { snapshot: async (id) => values[id] },
  });
  return tasks.prepare_portfolio_brief(
    {
      accountIds: Object.keys(values),
      snapshots: Object.fromEntries(Object.values(values).map((x) => [x.accountId, x.id])),
      includeNews: false,
      ...input,
    },
    { allowedScopes: ['broker', 'portfolio'] },
  );
}
test('invalid position/cash containers and rows cannot silently become a complete cash-only portfolio', async () => {
  for (const [key, value] of [
    ['positions', [null]],
    ['positions', { not: 'array' }],
    ['positions', null],
    ['positions', undefined],
    ['positions', [false]],
    ['cash', [null]],
    ['cash', { currency: 'USD', cash: '100' }],
  ]) {
    const data = snapshot();
    data.data[key] = value;
    const before = structuredClone(data);
    const result = await run({ DU1: data });
    assert.equal(result.status, 'BLOCKED', JSON.stringify([key, value]));
    assert.equal(result.data, null);
    assert(result.missing.some((x) => x.field === 'PORTFOLIO_SNAPSHOT_INVALID'));
    assert.deepEqual(data, before);
    assert.deepEqual(result.effects, []);
  }
});
test('invalid currency, identity, amount types and unsafe numbers are rejected before combining any account', async () => {
  for (const [key, patch] of [
    ['positions', { instrumentId: '' }],
    ['positions', { instrumentId: ' 1' }],
    ['positions', { currency: 'usd' }],
    ['positions', { currency: 'USDD' }],
    ['positions', { marketValue: true }],
    ['positions', { marketValue: '100 USD' }],
    ['positions', { marketValue: 9007199254740992 }],
    ['cash', { currency: 'usd' }],
    ['cash', { cash: { amount: 10 } }],
  ]) {
    const data = snapshot('DU2');
    Object.assign(data.data[key][0], patch);
    const result = await run({ DU1: snapshot(), DU2: data });
    assert.equal(result.status, 'BLOCKED', JSON.stringify(patch));
    assert.equal(result.data, null);
  }
});
test('unknown currency or value remains partial; explicit empty positions differ from missing positions', async () => {
  for (const [key, patch] of [
    ['cash', { currency: null }],
    ['cash', { currency: undefined }],
    ['cash', { cash: null }],
    ['positions', { currency: null }],
    ['positions', { marketValue: null }],
    ['positions', { marketValue: '123456789012345.00' }],
  ]) {
    const data = snapshot();
    Object.assign(data.data[key][0], patch);
    const result = await run({ DU1: data });
    assert.equal(result.status, 'PARTIAL', JSON.stringify(patch));
    assert.ok(result.missing.length);
    assert(result.data.currencies.some((x) => x.netAssetValue === null));
  }
  const empty = snapshot();
  empty.data.positions = [];
  const result = await run({ DU1: empty });
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.currencies[0].netAssetValue, '100');
  const unknownCash = snapshot('DU2');
  unknownCash.data.positions = [];
  unknownCash.data.cash[0].currency = null;
  const mixed = await run({ DU1: snapshot(), DU2: unknownCash });
  assert.equal(mixed.status, 'PARTIAL');
  assert(mixed.data.currencies.every((x) => x.netAssetValue === null));
  empty.data.cash = null;
  const noCash = await run({ DU1: empty });
  assert.equal(noCash.status, 'PARTIAL');
  assert.deepEqual(noCash.data.currencies, []);
});
test('compatible source instants require an explicit timezone and a valid calendar date', async () => {
  for (const value of [
    '2026-12-11',
    '2026-12-11T00:00:00',
    '2026-02-30T00:00:00Z',
    '2025-02-29T00:00:00Z',
    '2026-12-11T24:00:00Z',
    '2026-12-11T00:00:00+24:00',
  ]) {
    assert.equal(snapshotInstant(value), null, value);
    const data = snapshot();
    data.asOf = value;
    const result = await run({ DU1: data });
    assert.equal(result.status, 'PARTIAL');
    assert.equal(result.data.currencies[0].netAssetValue, null);
    assert(result.data.consolidation.reasons.includes('UNKNOWN_SNAPSHOT_TIME'));
  }
  assert.equal(snapshotInstant('2024-02-29T08:00:00+08:00'), Date.parse('2024-02-29T00:00:00Z'));
  const compatible = assessSnapshotConsolidation([
    snapshot(),
    { ...snapshot('DU2'), asOf: '2026-12-11T08:00:00+08:00' },
  ]);
  assert.equal(compatible.compatible, true);
});
test('validated rows retain unconsumed metadata and exact decimal source values; coverage is never coerced', async () => {
  const data = snapshot();
  const before = structuredClone(data);
  const parsed = PortfolioSnapshotDataSchema.parse(data.data);
  assert.deepEqual(parsed, data.data);
  const result = await run({ DU1: data });
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.currencies[0].netAssetValue, '223.45');
  assert.equal(result.data.accounts[0].positions[0].marketValue, '123.4500');
  assert.deepEqual(result.data.accounts[0].positions[0].sourceMetadata, { original: 'keep' });
  assert.deepEqual(data, before);
  data.data.coverage.positionsComplete = 'true';
  assert.equal((await run({ DU1: data })).status, 'BLOCKED');
});
