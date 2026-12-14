import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { PaperExecution } from '../paper.js';
import { resolveConfig } from '../config.js';

function setup(t, cash = '1000.00') {
  const home = mkdtempSync(join(tmpdir(), 'typed-simulation-'));
  const store = new TradingStore(join(home, 'state.sqlite'));
  const paper = new PaperExecution(
    store,
    resolveConfig({ execution: { mode: 'LOCAL_PAPER' } }),
    () => Date.parse('2026-11-21T15:00:00Z'),
  );
  const account = paper.createAccount({ name: 'Synthetic', currency: 'USD', initialCash: cash });
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const preview = (patch = {}) =>
    paper.preview({
      accountId: account.id,
      symbol: 'AAPL',
      assetClass: 'STOCK',
      side: 'BUY',
      positionEffect: 'OPEN',
      quantity: 100,
      type: 'LIMIT',
      limitPrice: '10.00',
      currency: 'USD',
      timeInForce: 'GTC',
      session: 'REGULAR',
      estimatedFees: '0.00',
      ...patch,
    });
  const accept = (patch = {}) => {
    const draft = preview(patch);
    paper.confirm(draft);
    return store.require('order', draft.id);
  };
  const fill = (row, patch = {}) =>
    paper.fill({
      id: row.id,
      revision: row.revision,
      quantity: row.remainingQuantity,
      price: row.order.limitPrice,
      fee: '0.00',
      eventId: `fill-${row.id}`,
      ...patch,
    });
  return { store, paper, account, preview, accept, fill };
}
const code = (expected) => (error) => error.code === expected;

test('simulation rejects undeclared authority, fractional quantities and foreign contract fields', (t) => {
  const { paper, store, preview } = setup(t);
  assert.throws(() => preview({ actor: 'human' }), code('INVALID_ORDER'));
  assert.throws(() => preview({ quantity: 0.5 }), code('INVALID_QUANTITY'));
  assert.throws(
    () =>
      preview({
        contract: {
          right: 'PUT',
          underlying: 'AAPL',
          multiplier: 100,
          strike: '10',
          expiration: '2026-12-18',
          standardDeliverableVerified: true,
        },
      }),
    code('CONTRACT_CONFLICT'),
  );
  const draft = preview();
  assert.throws(() => paper.confirm({ ...draft, approved: true }), code('CONFIRMATION_REQUIRED'));
  assert.equal(store.require('order', draft.id).status, 'DRAFT');
});

test('old synthetic order projection preserves original persisted bytes and cannot invent expiry', (t) => {
  const { paper, store, preview, account } = setup(t);
  const draft = preview();
  const original = store.require('order', draft.id);
  const { mode, ...order } = original.order;
  const { expiresAt, ...withoutExpiry } = original;
  store.put('order', draft.id, { ...withoutExpiry, order }, original.revision);
  const bytes = () =>
    store.db.prepare("SELECT body,revision FROM records WHERE kind='order' AND id=?").get(draft.id);
  const before = bytes();
  assert.equal(paper.orders(account.id)[0].order.mode, 'LOCAL_PAPER');
  assert.equal(paper.orders(account.id)[0].expiresAt, undefined);
  assert.throws(() => paper.confirm(draft), code('PREVIEW_EXPIRED'));
  assert.deepEqual(bytes(), before);
});

test('corrupt persisted position identity fails before account or order mutation', (t) => {
  const { paper, store, account, preview } = setup(t);
  const row = store.require('paperAccount', account.id);
  store.put(
    'paperAccount',
    row.id,
    {
      ...row,
      positions: { AAPL: { symbol: 'MSFT', assetClass: 'STOCK', contract: null, quantity: 100 } },
    },
    row.revision,
  );
  assert.throws(() => paper.account(account.id), code('ACCOUNT_RECORD_INVALID'));
  assert.throws(() => preview(), code('ACCOUNT_RECORD_INVALID'));
  assert.equal(store.list('order').length, 0);
});

test('audit failure after a fill rolls back cash, shares, order and fill atomically', (t) => {
  const { paper, store, account, accept, fill } = setup(t);
  const row = accept();
  const before = paper.account(account.id);
  const append = store.append.bind(store);
  store.append = () => {
    throw new Error('Synthetic audit failure');
  };
  assert.throws(() => fill(row), /Synthetic audit failure/);
  assert.deepEqual(paper.account(account.id), before);
  assert.deepEqual(store.require('order', row.id), row);
  assert.equal(store.list('paperFill').length, 0);
  store.append = append;
  fill(row);
  assert.equal(paper.account(account.id).positions.AAPL.quantity, 100);
});

test('stock sale fees reserve settled cash even when the future sale would cover them', (t) => {
  const { paper, preview, accept, fill } = setup(t);
  fill(accept());
  const sell = preview({ side: 'SELL', positionEffect: 'CLOSE', estimatedFees: '1.00' });
  assert.throws(() => paper.confirm(sell), code('CASH_COVERAGE'));
});

test('long-option sale fees cannot use future premiums as settled cash', (t) => {
  const { paper, preview, accept, fill } = setup(t, '100.00');
  const option = {
    symbol: 'AAPL261218C00020000',
    assetClass: 'OPTION',
    quantity: 1,
    limitPrice: '1.00',
    contract: {
      right: 'CALL',
      underlying: 'AAPL',
      multiplier: 100,
      strike: '20.00',
      expiration: '2026-12-18',
      standardDeliverableVerified: true,
    },
  };
  fill(accept(option));
  assert.throws(
    () =>
      paper.confirm(
        preview({ ...option, side: 'SELL', positionEffect: 'CLOSE', estimatedFees: '1.00' }),
      ),
    code('CASH_COVERAGE'),
  );
});

test('local simulation cannot run when configured for broker paper or readonly', (t) => {
  const { store } = setup(t);
  for (const mode of ['READ_ONLY', 'IBKR_PAPER']) {
    const paper = new PaperExecution(store, {
      execution: { mode },
      limits: { orderPreviewTtlMs: 300000 },
    });
    assert.throws(
      () => paper.createAccount({ name: 'Other', currency: 'USD', initialCash: '100' }),
      code('EXECUTION_DISABLED'),
    );
    assert.deepEqual(paper.expireDayOrders(), []);
  }
});
