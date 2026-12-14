import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWheelBrief } from '../../domain/src/wheel-brief.ts';
import { WheelBriefSchema } from '../../contracts/src/wheel-brief.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { TRADING_TASK_NAMES } from '../../contracts/src/trading-tasks.ts';
import { wheelFixture } from './wheel-brief-fixture.js';
const report = ({ snapshot, ledger }) => WheelBriefSchema.parse(buildWheelBrief(snapshot, ledger));
test('Wheel brief separates personal C=52.5 from broker cost55 and nets all explicit stock reservations', () => {
  const r = report(wheelFixture());
  const h = r.holdings[0];
  assert.equal(h.actualCostPerShare, '52.5');
  assert.equal(h.brokerCostBasis, '55');
  assert.equal(h.coveredShares, '100');
  assert.equal(h.otherReservedShares, '25');
  assert.equal(h.availableShares, '75');
  assert.equal(h.shortPutCashObligation, '4500');
  assert.equal(r.shortOptions[0].expiration, '2026-12-18');
  assert.equal(r.tradingAuthority, false);
  assert.equal(r.ledgerAsOf, null);
});
test('unknown deliverable, multiplier, underlying, coverage, reservations or option quantity cannot produce available shares', () => {
  for (const change of [
    (f) => delete f.snapshot.data.positions[1].multiplier,
    (f) => delete f.snapshot.data.positions[1].underlyingSymbol,
    (f) => (f.snapshot.data.positions[1].standardDeliverableVerified = false),
    (f) => (f.snapshot.data.positions[1].settlementType = 'CASH'),
    (f) => (f.snapshot.data.positions[1].deliverableShares = '150'),
    (f) => (f.snapshot.data.positions[1].expiration = '20260230'),
    (f) => (f.snapshot.data.coverage.positionsComplete = false),
    (f) => delete f.snapshot.data.coverage.stockReservationsComplete,
    (f) => delete f.snapshot.data.stockReservations,
    (f) => (f.snapshot.data.positions[1].quantity = 'unknown'),
    (f) => (f.snapshot.data.stockReservations[0].id = 'call-1'),
    (f) => f.snapshot.data.stockReservations.push({ ...f.snapshot.data.stockReservations[0] }),
  ]) {
    const f = wheelFixture();
    change(f);
    assert.equal(report(f).holdings[0].availableShares, null);
  }
});
test('unknown put obligations never become cash available and unknown right blocks exposure completeness', () => {
  const f = wheelFixture();
  delete f.snapshot.data.positions[2].multiplier;
  assert.equal(report(f).holdings[0].shortPutCashObligation, null);
  delete f.snapshot.data.positions[2].right;
  assert.equal(report(f).holdings[0].availableShares, null);
});
test('cost ownership, duplicate mappings and ledger quantity mismatch fail closed without leaking another account cost', () => {
  for (const change of [
    (f) => (f.ledger.positions[0].accountId = 'OTHER'),
    (f) => (f.ledger.positions[0].accountScopeConfirmed = false),
    (f) => f.ledger.positions.push({ ...f.ledger.positions[0] }),
  ]) {
    const f = wheelFixture();
    change(f);
    assert.equal(report(f).holdings[0].nominalCost, null);
    assert.equal(report(f).holdings[0].availableShares, null);
  }
  const f = wheelFixture();
  f.ledger.positions[0].shares = '201';
  assert.equal(report(f).holdings[0].availableShares, null);
});
test('signed premiums, Q zero, negative coverage and fractional decimals retain exact display semantics', () => {
  const f = wheelFixture();
  f.ledger.positions[0].netPremium = '-500';
  assert.equal(report(f).holdings[0].actualCostPerShare, '57.5');
  f.snapshot.data.stockReservations[0].shares = '100.01';
  assert.equal(report(f).holdings[0].availableShares, '-0.01');
  f.ledger.positions[0].shares = '0';
  f.ledger.positions[0].nominalCost = '0';
  assert.equal(report(f).holdings[0].actualCostPerShare, null);
});
test('same symbol in separate currencies stays isolated and malformed expiry is not normalized as a valid day', () => {
  const f = wheelFixture();
  f.snapshot.data.positions.push({
    ...f.snapshot.data.positions[0],
    instrumentId: 'stock-CAD',
    currency: 'CAD',
    quantity: '9',
  });
  f.snapshot.data.positions[2].expiration = '2026-02-30';
  const r = report(f);
  assert.equal(r.holdings.length, 2);
  assert.equal(r.holdings[1].nominalCost, null);
  assert.equal(r.shortOptions[1].expiration, null);
});
test('task requires independent ledger scope before reading, defaults to no ledger read and preserves exactly ten trading tasks', async () => {
  const f = wheelFixture();
  let brokerReads = 0;
  let ledgerReads = 0;
  const task = createTradingTasks({
    now: () => Date.parse(f.snapshot.asOf),
    createId: () => 'brief-task',
    accounts: {
      snapshot: async () => {
        brokerReads++;
        return f.snapshot;
      },
    },
    ledger: {
      read: () => {
        ledgerReads++;
        return f.ledger;
      },
    },
  });
  const input = {
    accountIds: [f.snapshot.accountId],
    includeNews: false,
    snapshots: { [f.snapshot.accountId]: f.snapshot.id },
  };
  const context = { allowedScopes: ['broker', 'portfolio'] };
  const denied = await task.prepare_portfolio_brief({ ...input, includeWheel: true }, context);
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(brokerReads, 0);
  assert.equal(ledgerReads, 0);
  const plain = await task.prepare_portfolio_brief(input, context);
  assert.equal(plain.data.wheel, undefined);
  assert.equal(ledgerReads, 0);
  const allowed = await task.prepare_portfolio_brief(
    { ...input, includeWheel: true },
    { allowedScopes: [...context.allowedScopes, 'ledger'] },
  );
  assert.equal(allowed.data.wheel[0].holdings[0].actualCostPerShare, '52.5');
  assert.equal(ledgerReads, 1);
  assert.equal(allowed.submitted, false);
  assert.equal(TRADING_TASK_NAMES.length, 10);
});
test('partial Wheel evidence remains PARTIAL; wrong fixed snapshot and cancellation do not yield a report', async () => {
  const f = wheelFixture();
  delete f.snapshot.data.stockReservations;
  const task = createTradingTasks({
    now: () => Date.parse(f.snapshot.asOf),
    createId: () => 'brief-task',
    accounts: { snapshot: async () => f.snapshot },
    ledger: { read: () => f.ledger },
  });
  const input = { accountIds: [f.snapshot.accountId], includeNews: false, includeWheel: true };
  const context = { allowedScopes: ['broker', 'portfolio', 'ledger'] };
  assert.equal((await task.prepare_portfolio_brief(input, context)).status, 'PARTIAL');
  const wrong = await task.prepare_portfolio_brief(
    { ...input, snapshots: { [f.snapshot.accountId]: 'other-snapshot' } },
    context,
  );
  assert.deepEqual(wrong.data.wheel, []);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    task.prepare_portfolio_brief(input, { ...context, signal: controller.signal }),
  );
});
