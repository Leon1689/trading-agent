import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileCash } from '../../domain/src/cash-reconciliation.ts';
import {
  CashEvidenceSchema,
  CashEvidenceListSchema,
  CashReconciliationRowSchema,
} from '../../contracts/src/cash-reconciliation.ts';
import {
  parseCashMovementCsv,
  cashMovementCsvHeader,
} from '../../contracts/src/cash-movement-csv.ts';
const now = Date.parse('2026-12-08T12:00:00Z');
const observation = {
  currency: 'USD',
  cash: '1000.3',
  asOf: '2026-12-08T10:00:00Z',
  semantic: 'broker_cash_balance_not_csp_available_cash',
};
const event = (eventId, netAmount, patch = {}) => ({
  eventId,
  accountId: 'DU1',
  currency: 'USD',
  at: '2026-12-08T09:00:00Z',
  netAmount,
  kind: 'TRADE',
  sourceRef: 'Explicit synthetic cash statement',
  ...patch,
});
const evidence = (patch = {}) => ({
  currency: 'USD',
  opening: {
    balance: '1000',
    asOf: '2026-12-08T00:00:00Z',
    sourceRef: 'Explicit synthetic opening',
  },
  basis: 'SEPARATELY_BOOKED_NET_CASH_MOVEMENTS',
  declaredComplete: true,
  events: [event('one', '0.1'), event('two', '0.2')],
  ...patch,
});
const run = (value = evidence(), obs = [observation]) => reconcileCash('DU1', value, obs, now);
test('cash reconciliation uses exact signed decimals, distinct units and independent known arithmetic', () => {
  const result = run();
  assert.equal(result.status, 'MATCH_DECLARED');
  assert.equal(result.netMovements, '0.3');
  assert.equal(result.expectedCash, '1000.3');
  assert.equal(result.difference, '0');
  assert.equal(result.authority, 'USER_DECLARED_EVIDENCE');
  assert.equal(CashReconciliationRowSchema.safeParse(result).success, true);
  const negative = run(
    evidence({
      opening: { balance: '-0.01', asOf: '2026-12-08T00:00:00Z', sourceRef: 'fixture' },
      events: [event('credit', '0.03'), event('fee', '-0.01', { kind: 'FEE' })],
    }),
    [{ ...observation, cash: '0.01000001' }],
  );
  assert.equal(negative.expectedCash, '0.01');
  assert.equal(negative.difference, '0.00000001');
  assert.equal(negative.status, 'DIFFERENCE_DECLARED');
});
test('exact duplicate movements are counted once and conflicting copies retain all original observations', () => {
  const first = event('same', '0.3');
  const duplicate = run(evidence({ events: [first, { ...first }] }));
  assert.equal(duplicate.status, 'MATCH_DECLARED');
  assert.equal(duplicate.duplicateCount, 1);
  assert.equal(duplicate.events[0].observations.length, 2);
  const conflict = run(evidence({ events: [first, { ...first, netAmount: '-0.3' }] }));
  assert.equal(conflict.status, 'UNRESOLVED');
  assert.equal(conflict.expectedCash, null);
  assert.deepEqual(
    conflict.events[0].observations.map((x) => x.netAmount),
    ['0.3', '-0.3'],
  );
  assert.ok(conflict.issues.includes('CASH_EVENT_ID_CONFLICT'));
});
test('cash interval excludes opening and includes closing without assuming fetch timestamps or timezone', () => {
  const included = run(evidence({ events: [event('at-close', '0.3', { at: observation.asOf })] }));
  assert.equal(included.status, 'MATCH_DECLARED');
  for (const at of [
    '2026-12-08T00:00:00Z',
    '2026-12-08T10:00:00.001Z',
    '2026-12-08 09:00:00',
    '2026-02-30T09:00:00Z',
    '2026-12-08T09:00:00.0001Z',
  ]) {
    const result = run(evidence({ events: [event('bad', '0.3', { at })] }));
    assert.equal(result.status, 'UNRESOLVED');
    assert.ok(result.issues.includes('CASH_EVENT_OUTSIDE_PERIOD'));
  }
  for (const asOf of [null, '2026-12-09T10:00:00Z', '2026-12-08 10:00:00', '2026-12-08T00:00:00Z'])
    assert.equal(run(evidence(), [{ ...observation, asOf }]).status, 'UNRESOLVED');
});
test('mixed account/currency observations and absent or ambiguous cash basis never become matches', () => {
  for (const patch of [{ accountId: 'DU2' }, { currency: 'HKD' }]) {
    const result = run(evidence({ events: [event('wrong', '0.3', patch)] }));
    assert.equal(result.status, 'UNRESOLVED');
    assert.equal(result.netMovements, null);
  }
  for (const observations of [
    [],
    [observation, { ...observation }],
    [{ ...observation, semantic: null }],
    [{ ...observation, cash: null }],
    [{ ...observation, currency: 'HKD' }],
  ])
    assert.equal(run(evidence(), observations).status, 'UNRESOLVED');
});
test('an incomplete declaration and explicit empty statement cannot silently prove complete history', () => {
  const partial = run(evidence({ declaredComplete: false }));
  assert.equal(partial.status, 'UNVERIFIED');
  assert.equal(partial.expectedCash, '1000.3');
  assert.ok(partial.issues.includes('CASH_HISTORY_NOT_DECLARED_COMPLETE'));
  const empty = run(evidence({ events: [] }), [{ ...observation, cash: '1000' }]);
  assert.equal(empty.status, 'MATCH_DECLARED');
  assert.equal(empty.uniqueCount, 0);
  assert.equal(empty.netMovements, '0');
  assert.equal(empty.authority, 'USER_DECLARED_EVIDENCE');
});
test('large totals remain exact and neither evidence nor snapshot inputs are mutated', () => {
  const value = evidence({
    opening: {
      balance: '99999999999999.99999999',
      asOf: '2026-12-08T00:00:00Z',
      sourceRef: 'fixture',
    },
    events: [event('one', '99999999999999.99999999'), event('two', '99999999999999.99999999')],
  });
  const frozen = structuredClone(value);
  Object.freeze(value);
  Object.freeze(value.events);
  Object.freeze(observation);
  const result = run(value, [observation]);
  assert.equal(result.expectedCash, '299999999999999.99999997');
  assert.deepEqual(value, frozen);
  assert.equal(CashReconciliationRowSchema.safeParse(result).success, true);
});
test('cash evidence rejects exponent, nonfinite, unknown keys, missing completeness and unsupported time precision', () => {
  for (const patch of [
    { opening: { ...evidence().opening, balance: '1e3' } },
    { declaredComplete: undefined },
    { authority: 'BROKER' },
    { events: [event('bad', 'NaN')] },
    { events: [event('bad', '0.000000001')] },
    { events: [event('bad', '1', { at: '2026-12-08T00:00:00.0001Z' })] },
  ])
    assert.equal(CashEvidenceSchema.safeParse(evidence(patch)).success, false);
  assert.equal(CashEvidenceListSchema.safeParse([evidence(), evidence()]).success, false);
});
test('CSV parses quoted commas/newlines/escaped quotes, BOM and empty explicitly selected statements', () => {
  const csv =
    '\uFEFF' +
    cashMovementCsvHeader +
    'one,DU1,USD,2026-12-08T09:00:00Z,0.3,TRADE,"statement, line\nwith ""quotes"""\r\n';
  const rows = parseCashMovementCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sourceRef, 'statement, line\nwith "quotes"');
  assert.deepEqual(parseCashMovementCsv(cashMovementCsvHeader), []);
});
test('CSV rejects malformed fields, missing headers, excessive records, unsupported units and unterminated quotes', () => {
  const row = 'one,DU1,USD,2026-12-08T09:00:00Z,0.3,TRADE,statement\n';
  for (const value of [
    '',
    row,
    cashMovementCsvHeader + 'one,DU1\n',
    cashMovementCsvHeader + '"unclosed',
    cashMovementCsvHeader + row.replace('0.3', '1e3'),
    cashMovementCsvHeader + row.repeat(2001),
    cashMovementCsvHeader + '"one"x,DU1,USD,2026-12-08T09:00:00Z,0.3,TRADE,statement',
  ])
    assert.throws(() => parseCashMovementCsv(value));
});
