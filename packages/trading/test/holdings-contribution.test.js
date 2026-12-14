import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { createAccountServices } from '../../infrastructure/src/account-adapters.ts';
import { HoldingsContributionInputSchema } from '../../contracts/src/holdings-contribution.ts';
import { summarizeHoldingsContribution } from '../../domain/src/holdings-contribution.ts';

const scopes = ['files', 'broker', 'portfolio', 'market'];
const context = { authority: 'HUMAN_UI', allowedScopes: scopes };
export function contributionEvidence() {
  return {
    schemaVersion: 1,
    accountId: 'DU1',
    snapshotId: 'snap',
    sourceId: 'export-2025-01-02',
    sourceDescription: 'Synthetic net PnL export for validation',
    sourceObservedAt: '2025-01-02T22:00:00Z',
    periodStartAt: '2025-01-01T21:00:00Z',
    periodEndAt: '2025-01-02T21:00:00Z',
    timeZone: 'America/New_York',
    basis: 'NET_PERIOD_PNL_INCLUDING_INCOME_AND_FEES',
    rows: [
      {
        instrumentId: 'stk1',
        symbol: 'TEST',
        currency: 'USD',
        positionStatus: 'HELD_AT_SNAPSHOT',
        netPnlCents: '123',
      },
      {
        instrumentId: 'closed',
        symbol: 'OLD',
        currency: 'USD',
        positionStatus: 'CLOSED_DURING_PERIOD',
        netPnlCents: '-23',
      },
      {
        instrumentId: 'stk2',
        symbol: 'TEST2',
        currency: 'EUR',
        positionStatus: 'HELD_AT_SNAPSHOT',
        netPnlCents: null,
      },
    ],
    totals: [
      { currency: 'USD', totalNetPnlCents: '150' },
      { currency: 'EUR', totalNetPnlCents: null },
    ],
  };
}
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'contribution-'));
  const store = new TradingStore(join(home, 'state.sqlite'));
  const state = { allowed: ['DU1'], calls: 0 };
  const create = () =>
    createAccountServices({
      store,
      listLimit: 200,
      allowedAccountIds: () => state.allowed,
      fail: (code, message, status) => new TradingError(code, message, status),
      broker: {
        accounts: async () => {
          state.calls++;
          throw new Error('No network');
        },
        snapshot: async () => {
          state.calls++;
          throw new Error('No network');
        },
      },
    });
  store.put(
    'snapshot',
    'snap',
    {
      accountId: 'DU1',
      immutable: true,
      source: 'test-fixture',
      mode: 'synthetic',
      asOf: '2025-01-02T21:01:00Z',
      receivedAt: '2025-01-02T21:02:00Z',
      data: {
        accountId: 'DU1',
        positions: [
          { instrumentId: 'stk1', symbol: 'TEST', currency: 'USD' },
          { instrumentId: 'stk2', symbol: 'TEST2', currency: 'EUR' },
        ],
        cash: [],
      },
    },
    0,
  );
  store.put(
    'holdingsReport',
    'original',
    {
      accountId: 'DU1',
      snapshotId: 'snap',
      immutable: true,
      requiredScopes: ['broker', 'portfolio', 'market'],
      holdings: { accountId: 'DU1', snapshotId: 'snap' },
      dailyContribution: { status: 'UNAVAILABLE' },
    },
    0,
  );
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { store, state, create, services: create() };
}

test('contribution input requires exact integer cents, explicit source/period, unique identities and currency totals', () => {
  const valid = contributionEvidence();
  assert.equal(HoldingsContributionInputSchema.safeParse(valid).success, true);
  assert.equal(
    HoldingsContributionInputSchema.safeParse({ ...valid, periodStartAt: '2024-12-30T21:00:00Z' })
      .success,
    true,
  );
  for (const mutate of [
    (x) => {
      x.extra = true;
    },
    (x) => {
      x.rows[0].netPnlCents = '1.23';
    },
    (x) => {
      x.rows[0].netPnlCents = '-0';
    },
    (x) => {
      x.rows[0].netPnlCents = 123;
    },
    (x) => {
      x.rows.push(x.rows[0]);
    },
    (x) => {
      x.totals.push(x.totals[0]);
    },
    (x) => {
      x.totals.pop();
    },
    (x) => {
      x.timeZone = 'Invalid/Zone';
    },
    (x) => {
      x.periodEndAt = x.periodStartAt;
    },
    (x) => {
      x.periodStartAt = '2024-11-20T21:00:00Z';
    },
    (x) => {
      x.sourceObservedAt = x.periodStartAt;
    },
  ]) {
    const input = structuredClone(valid);
    mutate(input);
    assert.equal(HoldingsContributionInputSchema.safeParse(input).success, false);
  }
});
test('contribution sums exact cents by currency and keeps unknown, missing and unallocated values distinct', () => {
  const evidence = contributionEvidence();
  evidence.rows[0].netPnlCents = '999999999999999999';
  const rows = summarizeHoldingsContribution(evidence, [
    { instrumentId: 'stk1', currency: 'USD' },
    { instrumentId: 'unlisted', currency: 'USD' },
    { instrumentId: 'stk2', currency: 'EUR' },
  ]);
  assert.equal(rows[0].knownPositionPnlCents, '999999999999999976');
  assert.equal(rows[0].unallocatedPnlCents, '-999999999999999826');
  assert.deepEqual(rows[0].missingPositionIds, ['unlisted']);
  assert.equal(rows[1].unknownRows, 1);
  assert.equal(rows[1].unallocatedPnlCents, null);
  assert.equal(
    rows.every((row) => !row.arithmeticMatched),
    true,
  );
  evidence.rows = [{ instrumentId: 'a', currency: 'USD', netPnlCents: '0' }];
  evidence.totals = [{ currency: 'USD', totalNetPnlCents: '0' }];
  assert.equal(summarizeHoldingsContribution(evidence, [])[0].arithmeticMatched, true);
});
test('human import preserves original report and snapshot, deduplicates across service recreation and indexes immutable versions', (t) => {
  const f = fixture(t);
  const original = f.store.require('holdingsReport', 'original');
  const snapshot = f.store.require('snapshot', 'snap');
  const evidence = contributionEvidence();
  const imported = f.services.holdingsReports.importContribution('original', 1, evidence, context);
  assert.equal(imported.importedContribution.authority, 'HUMAN_IMPORTED_UNVERIFIED');
  assert.equal(imported.contributionSummary[0].knownPositionPnlCents, '100');
  assert.equal(imported.contributionSummary[0].unallocatedPnlCents, '50');
  assert.equal(imported.contributionSummary[1].unknownRows, 1);
  assert.equal(
    f.create().holdingsReports.importContribution('original', 1, evidence, context).id,
    imported.id,
  );
  assert.deepEqual(f.store.require('holdingsReport', 'original'), original);
  assert.deepEqual(f.store.require('snapshot', 'snap'), snapshot);
  assert.equal(
    f.services.holdingsReports.get('original', context).contributionVersions[0].id,
    imported.id,
  );
  assert.equal(
    f.store.events().filter((event) => event.type === 'holdings.contribution.imported').length,
    1,
  );
  assert.equal(f.state.calls, 0);
  assert.deepEqual(f.store.list('tradeIntent'), []);
  assert.throws(
    () => f.services.holdingsReports.importContribution(imported.id, 1, evidence, context),
    { code: 'CONTRIBUTION_SOURCE' },
  );
});
test('contribution import rejects missing grants, stale versions, identity/position/window mismatch and revocation before persistence', (t) => {
  const f = fixture(t);
  for (const scope of scopes)
    assert.throws(
      () =>
        f.services.holdingsReports.importContribution('original', 1, contributionEvidence(), {
          authority: 'HUMAN_UI',
          allowedScopes: scopes.filter((x) => x !== scope),
        }),
      { code: 'SCOPE_DENIED' },
    );
  assert.throws(
    () =>
      f.services.holdingsReports.importContribution('original', 1, contributionEvidence(), {
        ...context,
        authority: 'MODEL',
      }),
    { code: 'SCOPE_DENIED' },
  );
  assert.throws(
    () =>
      f.services.holdingsReports.importContribution('original', 2, contributionEvidence(), context),
    { code: 'REVISION_CONFLICT' },
  );
  for (const mutate of [
    (x) => {
      x.accountId = 'DU2';
    },
    (x) => {
      x.snapshotId = 'other';
    },
    (x) => {
      x.rows[0].symbol = 'OTHER';
    },
    (x) => {
      x.rows[0].positionStatus = 'CLOSED_DURING_PERIOD';
    },
    (x) => {
      x.rows[1].positionStatus = 'HELD_AT_SNAPSHOT';
    },
    (x) => {
      x.sourceObservedAt = '2099-01-01T00:00:00Z';
    },
    (x) => {
      x.periodEndAt = '2025-01-02T21:02:00Z';
    },
  ]) {
    const evidence = contributionEvidence();
    mutate(evidence);
    assert.throws(() =>
      f.services.holdingsReports.importContribution('original', 1, evidence, context),
    );
  }
  const controller = new AbortController();
  controller.abort();
  assert.throws(() =>
    f.services.holdingsReports.importContribution('original', 1, contributionEvidence(), {
      ...context,
      signal: controller.signal,
    }),
  );
  const snapshot = f.store.require('snapshot', 'snap');
  f.store.put(
    'snapshot',
    'snap',
    { ...snapshot, data: { ...snapshot.data, cash: [{ currency: 'JPY', cash: '100' }] } },
    snapshot.revision,
  );
  assert.throws(
    () =>
      f.services.holdingsReports.importContribution('original', 1, contributionEvidence(), context),
    { code: 'CONTRIBUTION_POSITIONS' },
  );
  f.state.allowed = [];
  assert.throws(
    () =>
      f.services.holdingsReports.importContribution('original', 1, contributionEvidence(), context),
    { code: 'ACCOUNT_SCOPE' },
  );
  assert.equal(f.store.list('holdingsReport').length, 1);
  assert.deepEqual(f.store.list('holdingsContributionIndex'), []);
});
test('contribution report, source index and audit roll back together on storage failure', (t) => {
  const f = fixture(t);
  f.store.append = () => {
    throw new Error('Injected audit failure');
  };
  assert.throws(
    () =>
      f.services.holdingsReports.importContribution('original', 1, contributionEvidence(), context),
    /Injected/,
  );
  assert.equal(f.store.list('holdingsReport').length, 1);
  assert.deepEqual(f.store.list('holdingsContributionIndex'), []);
});
test('reading imported contribution rejects tampered content and changed source snapshot while preserving stored originals', (t) => {
  const f = fixture(t);
  const record = f.services.holdingsReports.importContribution(
    'original',
    1,
    contributionEvidence(),
    context,
  );
  const bad = structuredClone(f.store.require('holdingsReport', record.id));
  bad.importedContribution.evidence.rows[0].netPnlCents = '456';
  f.store.put('holdingsReport', record.id, bad, 1);
  assert.throws(() => f.services.holdingsReports.get(record.id, context), {
    code: 'REPORT_RECORD_INVALID',
  });
  assert.throws(() => f.services.holdingsReports.get('original', context), {
    code: 'REPORT_RECORD_INVALID',
  });
  f.store.put('holdingsReport', record.id, record, 2);
  const snap = f.store.require('snapshot', 'snap');
  f.store.put('snapshot', 'snap', snap, 1);
  assert.throws(() => f.services.holdingsReports.get(record.id, context), {
    code: 'REPORT_RECORD_INVALID',
  });
  assert.equal(f.store.require('holdingsReport', 'original').revision, 1);
});
