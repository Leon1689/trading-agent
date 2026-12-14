import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../../infrastructure/src/trading-store.ts';
import { createReconciliationService } from '../../infrastructure/src/reconciliation-adapters.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
const context = { actor: 'human', humanSessionId: 'synthetic-browser', traceId: 'synthetic-trace' };
const allowedScopes = ['broker', 'ledger'];
const namespace = {
  provider: 'IBKR',
  environment: 'LOCAL_SIM',
  namespace: 'resolution-fixture',
  confirmed: true,
};
const original = {
  executionId: 'e1',
  accountId: 'DU1',
  orderRef: 'order-ref',
  instrumentId: '101',
  side: 'BUY',
  quantity: '1',
  price: '50.0100',
  commission: null,
  netAmount: null,
  currency: 'USD',
  asOf: '2026-12-11T01:00:00Z',
};
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'execution-resolution-'));
  let store = new TradingStore(join(home, 'state.sqlite'));
  let now = Date.parse('2026-12-11T01:01:00Z');
  const ledger = { revision: 1, positions: {} };
  const peers = [];
  const build = (target = store) =>
    createReconciliationService({
      store: target,
      readLedger: () => structuredClone(ledger),
      now: () => now,
      listLimit: 100,
      createError: (code, message, status) => new TradingError(code, message, status),
    });
  let service = build();
  let count = 0;
  function snapshot(rows = [original]) {
    return store.put(
      'snapshot',
      `s${++count}`,
      {
        immutable: true,
        accountId: 'DU1',
        mode: 'synthetic',
        source: 'fixture',
        inputAuthority: 'SYNTHETIC_FIXTURE',
        receivedAt: '2026-12-11T01:00:00Z',
        data: { accountId: 'DU1', positions: [], executions: rows },
      },
      0,
    );
  }
  function report(snapshotId) {
    return service.create({
      snapshotId,
      accountId: 'DU1',
      ledgerRevision: ledger.revision,
      accountScopeConfirmed: true,
      bindings: [],
      executionNamespace: namespace,
    });
  }
  store.put(
    'tradeIntent',
    'order',
    {
      status: 'ACKNOWLEDGED',
      fields: { accountId: 'DU1', conid: '101', side: 'BUY', currency: 'USD', quantity: '3' },
      clientOrderId: 'order-ref',
      receipt: { filledQuantity: '2.00000001' },
    },
    0,
  );
  const first = snapshot();
  report(first.id);
  const second = snapshot([{ ...original, quantity: '2.00000001', commission: '0.01' }]);
  const conflict = report(second.id);
  function prepare(current = conflict, patch = {}, actor = context) {
    const item = current.executionObservations.items[0];
    return service.humanResolution.prepare(
      {
        reportId: current.id,
        reportRevision: current.revision,
        key: item.key,
        observationRevision: item.revision,
        resolutionRevision: item.resolution?.revision ?? 0,
        action: 'SELECT',
        selectedFingerprint: item.variants[1].fingerprint,
        note: 'Synthetic explicit source comparison; keep raw evidence.',
        allowedScopes,
        ...patch,
      },
      actor,
    );
  }
  function apply(preview, patch = {}, actor = context) {
    return service.humanResolution.apply(
      { id: preview.id, digest: preview.digest, humanReviewed: true, allowedScopes, ...patch },
      actor,
    );
  }
  t.after(() => {
    for (const peer of peers) peer.close();
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    get store() {
      return store;
    },
    get service() {
      return service;
    },
    ledger,
    first,
    second,
    conflict,
    snapshot,
    report,
    prepare,
    apply,
    peer: () => {
      const peer = new TradingStore(join(home, 'state.sqlite'));
      peers.push(peer);
      return build(peer);
    },
    advance: (ms) => {
      now += ms;
    },
    restart: () => {
      store.close();
      store = new TradingStore(join(home, 'state.sqlite'));
      service = build();
    },
  };
}
test('explicit selection affects only a new fixed report and keeps raw variants, order, ledger and historical report unchanged', (t) => {
  const f = fixture(t);
  const originals = JSON.stringify(f.store.list('executionObservation'));
  const order = JSON.stringify(f.store.list('tradeIntent'));
  const reportBefore = JSON.stringify(f.store.require('reconciliation', f.conflict.id));
  assert.equal(f.conflict.orderFills[0].visibleQuantity, '0');
  const preview = f.prepare();
  assert.equal(f.store.list('executionResolution').length, 0);
  assert.equal(preview.observation.variants.length, 2);
  const saved = f.apply(preview);
  assert.equal(saved.authority, 'HUMAN_DECLARED');
  assert.equal(saved.revision, 1);
  assert.equal(f.service.get(f.conflict.id).stale, true);
  assert.equal(JSON.stringify(f.store.require('reconciliation', f.conflict.id)), reportBefore);
  f.restart();
  const next = f.report(f.second.id);
  assert.equal(next.stale, false);
  assert.equal(next.executionConflictCount, 1);
  assert.equal(next.executions[0].evidenceBasis, 'HUMAN_DECLARED_SELECTION');
  assert.equal(next.orderFills[0].visibleQuantity, '2.00000001');
  assert.equal(next.orderFills[0].knownCommission, '0.01');
  assert.equal(next.executionObservations.items[0].resolution.eventId, saved.eventId);
  assert.equal(JSON.stringify(f.store.list('executionObservation')), originals);
  assert.equal(JSON.stringify(f.store.list('tradeIntent')), order);
  assert.equal(f.ledger.revision, 1);
  assert.equal(next.ledgerUpdated, false);
  assert.equal(next.orderSubmissionEnabled, false);
  assert.ok(next.limitations.includes('HUMAN_SELECTED_EXECUTION_EVIDENCE'));
});
test('revoking a selection preserves both audit events and removes it from new report aggregation', (t) => {
  const f = fixture(t);
  f.apply(f.prepare());
  const selected = f.report(f.second.id);
  const preview = f.prepare(selected, {
    action: 'REVOKE',
    selectedFingerprint: null,
    note: 'Explicit withdrawal of synthetic judgment.',
  });
  assert.equal(preview.prior.revision, 1);
  assert.equal(preview.prior.action, 'SELECT');
  const result = f.apply(preview);
  assert.equal(result.revision, 2);
  assert.equal(result.action, 'REVOKE');
  assert.equal(f.service.get(selected.id).stale, true);
  const report = f.report(f.second.id);
  assert.equal(report.executions[0].status, 'CROSS_SNAPSHOT_CONFLICT');
  assert.equal(report.orderFills[0].visibleQuantity, '0');
  assert.equal(f.store.list('executionResolutionEvent').length, 2);
  assert.equal(f.store.list('executionObservation')[0].variants.length, 2);
});
test('new provenance or a new variant invalidates a selection and old previews even when a repeated numeric value looks equivalent', (t) => {
  const f = fixture(t);
  const preview = f.prepare();
  const next = f.snapshot([{ ...original, quantity: '2.00000001', commission: '0.01' }]);
  f.report(next.id);
  assert.throws(() => f.apply(preview), { code: 'EXECUTION_RESOLUTION_STALE' });
  const report = f.report(f.second.id);
  f.apply(f.prepare(report));
  const selected = f.report(f.second.id);
  assert.equal(selected.orderFills[0].visibleQuantity, '2.00000001');
  const newSource = f.snapshot([{ ...original, price: '50.01000' }]);
  const changed = f.report(newSource.id);
  assert.equal(changed.executionObservations.items[0].variants.length, 3);
  assert.equal(changed.orderFills[0].visibleQuantity, '0');
  assert.equal(changed.executions[0].status, 'CROSS_SNAPSHOT_CONFLICT');
  assert.equal(f.service.get(selected.id).stale, true);
});
test('human session, strict input, scope, digest, time and once-only checks reject without consuming an otherwise valid preview', (t) => {
  const f = fixture(t);
  const p = f.prepare();
  for (const [patch, actor, code] of [
    [{}, { ...context, humanSessionId: 'other' }, 'EXECUTION_RESOLUTION_STALE'],
    [{ digest: 'f'.repeat(64) }, context, 'EXECUTION_RESOLUTION_STALE'],
    [{ humanReviewed: false }, context, 'INVALID_INPUT'],
    [{ allowedScopes: ['broker'] }, context, 'INVALID_INPUT'],
    [{ actor: 'human' }, context, 'INVALID_INPUT'],
  ])
    assert.throws(() => f.apply(p, patch, actor), { code });
  const cancelled = new AbortController();
  cancelled.abort();
  assert.throws(() => f.apply(p, {}, { ...context, signal: cancelled.signal }));
  assert.throws(() => f.apply(p, {}, { ...context, actor: 'model' }), { code: 'SCOPE_DENIED' });
  assert.equal(f.store.list('executionResolution').length, 0);
  assert.equal(f.store.require('executionResolutionPreview', p.id).used, false);
  f.advance(-1);
  assert.throws(() => f.apply(p), { code: 'EXECUTION_RESOLUTION_STALE' });
  f.advance(1);
  f.apply(p);
  assert.throws(() => f.apply(p), { code: 'EXECUTION_RESOLUTION_STALE' });
  assert.equal(f.store.list('executionResolutionEvent').length, 1);
});
test('expired, stale report, alien key or absent variant cannot be used to select a version', (t) => {
  const f = fixture(t);
  assert.throws(() => f.prepare(undefined, { selectedFingerprint: 'b'.repeat(64) }), {
    code: 'EXECUTION_RESOLUTION_INVALID',
  });
  assert.throws(() => f.prepare(undefined, { key: 'b'.repeat(64) }), {
    code: 'EXECUTION_RESOLUTION_STALE',
  });
  assert.throws(() => f.prepare(undefined, { action: 'REVOKE', selectedFingerprint: null }), {
    code: 'EXECUTION_RESOLUTION_INVALID',
  });
  const p = f.prepare();
  f.advance(300000);
  assert.throws(() => f.apply(p), { code: 'EXECUTION_RESOLUTION_STALE' });
  f.advance(-300000);
  f.service.review({
    id: f.conflict.id,
    revision: f.conflict.revision,
    note: 'Record independent review only.',
  });
  assert.throws(() => f.apply(p), { code: 'EXECUTION_RESOLUTION_STALE' });
  assert.equal(f.store.list('executionResolution').length, 0);
});
test('competing previews and a second database connection cannot overwrite the first human decision', (t) => {
  const f = fixture(t);
  const a = f.prepare();
  const b = f.prepare(undefined, {
    selectedFingerprint: f.conflict.executionObservations.items[0].variants[0].fingerprint,
  });
  const peer = f.peer();
  f.apply(a);
  assert.throws(
    () =>
      peer.humanResolution.apply(
        { id: b.id, digest: b.digest, humanReviewed: true, allowedScopes },
        context,
      ),
    { code: 'EXECUTION_RESOLUTION_STALE' },
  );
  assert.equal(f.store.list('executionResolutionEvent').length, 1);
  assert.equal(
    f.store.list('executionResolution')[0].record.selectedFingerprint,
    a.selectedFingerprint,
  );
});
test('event, head and preview-consumption storage failures roll back the entire human action', (t) => {
  const f = fixture(t);
  const p = f.prepare();
  const put = f.store.put.bind(f.store);
  for (const kind of [
    'executionResolutionEvent',
    'executionResolution',
    'executionResolutionPreview',
  ]) {
    f.store.put = (name, ...args) => {
      if (name === kind) throw new Error('synthetic disk failure');
      return put(name, ...args);
    };
    assert.throws(() => f.apply(p), /synthetic disk failure/);
    assert.equal(f.store.list('executionResolution').length, 0);
    assert.equal(f.store.list('executionResolutionEvent').length, 0);
    assert.equal(f.store.require('executionResolutionPreview', p.id).used, false);
  }
  f.store.put = put;
  f.apply(p);
  assert.equal(f.store.list('executionResolutionEvent').length, 1);
});
test('altered preview or resolution records are rejected without rewriting original evidence', (t) => {
  const f = fixture(t);
  const p = f.prepare();
  const raw = f.store.require('executionResolutionPreview', p.id);
  raw.preview.note = 'Changed after review';
  f.store.put('executionResolutionPreview', p.id, raw, raw.revision);
  assert.throws(() => f.apply(p), { code: 'EXECUTION_RESOLUTION_STALE' });
  const valid = f.prepare();
  f.apply(valid);
  const head = f.store.list('executionResolution')[0];
  head.record.note = 'Changed decision';
  f.store.put('executionResolution', head.id, head, head.revision);
  assert.throws(() => f.report(f.second.id), { code: 'EXECUTION_RESOLUTION_CORRUPT' });
  assert.equal(f.store.list('executionObservation')[0].variants.length, 2);
});
