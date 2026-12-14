import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareExecutions,
  comparePositions,
  formatReconciliationDecimal,
  parseReconciliationDecimal,
} from '../../domain/src/reconciliation.ts';
import { createReconciliationService } from '../reconciliation.js';
import { TradingError } from '../errors.js';

const fail = (code, message, status) => new TradingError(code, message, status);
function snapshot() {
  return {
    id: 'snapshot',
    revision: 1,
    immutable: true,
    accountId: 'DU1',
    data: {
      accountId: 'DU1',
      positions: [
        {
          instrumentId: '1',
          symbol: 'TEST',
          currency: 'USD',
          assetClass: 'STK',
          quantity: '1.00000002',
        },
      ],
      executions: [],
      coverage: { positionsComplete: true },
    },
  };
}

test('pure quantity comparison retains eight decimal places and never mutates source facts', () => {
  const fixed = snapshot();
  const ledger = { revision: 1, positions: { TEST: { shares: '1.00000001' } } };
  const original = structuredClone({ fixed, ledger });
  const positions = comparePositions(
    ledger,
    fixed,
    [{ symbol: 'TEST', instrumentId: '1', currency: 'USD' }],
    fail,
  );
  assert.equal(positions[0].difference, '0.00000001');
  assert.deepEqual({ fixed, ledger }, original);
  assert.equal(
    formatReconciliationDecimal(parseReconciliationDecimal('-0.00000001')),
    '-0.00000001',
  );
  for (const value of ['1.000000001', 'NaN', Infinity, '', null])
    assert.equal(parseReconciliationDecimal(value), null);
});

test('missing order references cannot link to an incomplete draft with no client reference', () => {
  const fixed = snapshot();
  fixed.data.executions = [
    {
      executionId: 'e1',
      accountId: 'DU1',
      instrumentId: '1',
      side: 'B',
      quantity: '1',
      price: '10',
      currency: 'USD',
    },
  ];
  const result = compareExecutions(fixed, [
    {
      id: 'draft',
      revision: 1,
      status: 'NEEDS_INPUT',
      fields: { conid: 1, side: 'BUY', currency: 'USD' },
    },
  ]);
  assert.equal(result.executions[0].status, 'UNLINKED_ORDER_REF');
  assert.equal(result.executions[0].intentId, undefined);
});

test('pure execution matching counts exact duplicate facts once and preserves unknown commission', () => {
  const fixed = snapshot();
  const execution = {
    executionId: 'e1',
    accountId: 'DU1',
    orderRef: 'order-ref',
    instrumentId: '1',
    side: 'B',
    quantity: '0.00000002',
    price: '100',
    commission: null,
    currency: 'USD',
  };
  fixed.data.executions = [execution, { ...execution }];
  const orders = [
    {
      id: 'order',
      revision: 1,
      status: 'ACKNOWLEDGED',
      clientOrderId: 'order-ref',
      fields: { conid: 1, side: 'BUY', currency: 'USD', quantity: '0.00000002' },
      receipt: { filledQuantity: '0.00000002' },
    },
  ];
  const result = compareExecutions(fixed, orders);
  assert.equal(result.executions[0].occurrences, 2);
  assert.equal(result.orderFills[0].visibleQuantity, '0.00000002');
  assert.equal(result.orderFills[0].commissionComplete, false);
  assert.equal(result.orderFills[0].status, 'VISIBLE_QUANTITY_MATCH');
});

test('adapter projects order read facts without exposing approval fields or giving ledger write authority', () => {
  const reports = new Map();
  const order = {
    id: 'order',
    revision: 1,
    status: 'ACKNOWLEDGED',
    fields: { accountId: 'DU1', conid: 1, side: 'BUY', currency: 'USD', quantity: 1 },
  };
  Object.defineProperty(order, 'approval', {
    enumerable: true,
    get: () => assert.fail('approval must not be read'),
  });
  const writes = [];
  const service = createReconciliationService({
    store: {
      get: () => null,
      transaction: (work) => work(),
      db: {
        prepare: (sql) => {
          assert(sql.includes('LIMIT 10001'));
          return {
            all: (account) => {
              assert.equal(account, 'DU1');
              return [{ id: 'order' }];
            },
          };
        },
      },
      require: (kind, id) =>
        kind === 'snapshot' ? snapshot() : kind === 'tradeIntent' ? order : reports.get(id),
      list: () => [...reports.values()],
      put: (kind, id, value, revision) => {
        assert.equal(kind, 'reconciliation');
        writes.push(kind);
        const report = { ...value, id, revision: revision + 1 };
        reports.set(id, report);
        return report;
      },
    },
    readLedger: () => ({ revision: 1, positions: { TEST: { shares: '1' } } }),
    now: () => 0,
    listLimit: 200,
    createError: fail,
  });
  const result = service.create({
    snapshotId: 'snapshot',
    ledgerRevision: 1,
    accountScopeConfirmed: true,
    bindings: [],
  });
  assert.equal(result.ledgerUpdated, false);
  assert.equal(result.orderSubmissionEnabled, false);
  assert.deepEqual(writes, ['reconciliation']);
  assert.equal(service.store, undefined);
  assert.equal(service.ports, undefined);
  assert.equal(service.submit, undefined);
});
