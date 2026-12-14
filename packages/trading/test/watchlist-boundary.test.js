import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { createWatchlistAdapter } from '../../infrastructure/src/watchlist-adapters.ts';
const human = { actor: 'human' };
const model = { actor: 'model', allowedScopes: ['portfolio', 'researchWrite'] };
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'watchlist-test-'));
  const path = join(dir, 'state.sqlite');
  const store = new TradingStore(path);
  t.after(() => {
    if (store.db.isOpen) store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { store, path, service: createWatchlistAdapter(store) };
}
const item = {
  key: 'predict:kalshi:EVENT',
  platform: 'kalshi',
  marketId: 'EVENT',
  title: 'A research event',
};
test('watchlist persists across restart and keeps idempotent identity; platform collisions cannot overwrite', (t) => {
  const { store, path, service } = fixture(t);
  const first = service.add(item, human);
  assert.equal(first.revision, 1);
  assert.equal(service.add(item, model).revision, 1);
  assert.equal(store.events().length, 1);
  assert.throws(() => service.add({ ...item, platform: 'polymarket' }, human), {
    code: 'WATCHLIST_CONFLICT',
  });
  store.close();
  const reopened = new TradingStore(path);
  try {
    const page = createWatchlistAdapter(reopened).search({}, human);
    assert.equal(page.total, 1);
    assert.equal(page.items[0].marketId, 'EVENT');
  } finally {
    reopened.close();
  }
});
test('removed references are filtered before paging, stale revisions fail and re-add keeps history', (t) => {
  const { store, service } = fixture(t);
  for (let i = 0; i < 25; i++) {
    const row = service.add({ key: 'old-' + i, title: 'Old' }, human);
    service.remove({ id: row.id, revision: row.revision }, human);
  }
  const first = service.add(item, human);
  const page = service.search({ limit: 1, offset: 0 }, human);
  assert.equal(page.total, 1);
  assert.equal(page.items[0].id, first.id);
  const gone = service.remove({ id: first.id, revision: 1 }, human);
  assert.equal(gone.revision, 2);
  assert.equal(service.search({}, human).total, 0);
  assert.throws(() => service.remove({ id: first.id, revision: 1 }, human), {
    code: 'VERSION_CONFLICT',
  });
  assert.equal(service.add(item, human).revision, 3);
  assert.equal(store.list('watchlist', { limit: 100 }).length, 26);
});
test('missing private scope and model removal fail; audit failure rolls back without calling any execution port', (t) => {
  const { store, service } = fixture(t);
  assert.throws(() => service.add(item, { actor: 'model', allowedScopes: [] }), {
    code: 'SCOPE_DENIED',
  });
  const first = service.add(item, human);
  assert.throws(() => service.remove({ id: first.id, revision: 1 }, model), {
    code: 'HUMAN_REQUIRED',
  });
  const append = store.append;
  store.append = () => {
    throw new Error('audit failed');
  };
  assert.throws(() => service.remove({ id: first.id, revision: 1 }, human), /audit failed/);
  assert.equal(store.get('watchlist', first.id).removed, false);
  assert.equal(store.get('watchlist', first.id).revision, 1);
  store.append = append;
  assert.deepEqual(Object.keys(service).sort(), ['add', 'remove', 'search']);
});

test('a model can look up research without permission to pin new records', (t) => {
  const { service, store } = fixture(t);
  const reader = { actor: 'model', allowedScopes: ['portfolio'] };
  assert.throws(() => service.add(item, reader), { code: 'SCOPE_DENIED' });
  assert.equal(store.events().length, 0);
  service.add(item, model);
  assert.equal(service.search({ limit: 10, offset: 0 }, reader).items.length, 1);
  assert.equal(store.events().length, 1);
});
