import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { browserSession } from './paper-session-fixture.js';

import {
  accountProvider,
  budget,
  check,
  instant,
  sample,
  providerConfig,
} from '../../../packages/trading/test/execution-protection-fixture.js';
import {
  grant,
  seedFunding,
  sign,
  startRequest,
} from '../../../packages/trading/test/funding-tracking-fixture.js';
const url = '/api/human/funding/';
const read = url + 'status';
const refresh = { ...grant, refresh: true };
async function setup(t, seed = true) {
  const home = mkdtempSync(join(tmpdir(), 'tracking-http-'));
  const state = { t: Date.parse(instant), reads: 0 };
  const now = () => state.t;
  const runtime = await createStandaloneRuntime({
    home,
    now,
    config: providerConfig(),
    runner: async () => assert.fail('No model'),
    providers: accountProvider(async () => {
      state.reads++;
      if (state.delay) await state.delay();
      return sample(new Date(now()).toISOString());
    }),
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { force: true, recursive: true });
  });
  const store = runtime.service.store;
  const user = await browserSession(runtime);
  const other = () => browserSession(runtime, user.app);
  const select = async (accountId = 'DU1', revision = 0, s = user) =>
    s.ok(await s.post('/api/session/account-selection', { accountId, revision }));
  if (seed) seedFunding(store, now);
  const status = async () => user.ok(await user.post(read, refresh));
  const review = async (capitalMinor) =>
    user.ok(await user.post(url + 'review', startRequest(await status(), capitalMinor)));
  return { ...user, service: runtime.service, store, status, other, review, state, select };
}

test('funding endpoints require selected human session, exact scopes, values and CSRF without any broker access on rejection', async (t) => {
  const f = await setup(t);
  for (const name of ['status', 'review', 'release', 'confirm']) {
    assert.equal((await f.request(url + name, { method: 'POST' })).status, 401);
    assert.equal(
      (await f.post(url + name, refresh, 'POST', { 'x-trading-csrf': 'invalid' })).status,
      403,
    );
    assert.equal(
      (await f.post(url + name, refresh, 'POST', { origin: 'http://example.invalid' })).status,
      403,
    );
  }
  assert.equal((await f.post(read, refresh)).status, 409);
  await f.select();
  for (const [patch, code] of [
    [{ accountId: 'U1' }, 400],
    [{ accountId: 'DU2' }, 403],
    [{ selectionRevision: 2 }, 409],
    [{ actor: 'human' }, 400],
    [{ allowedScopes: ['trade', 'compute'] }, 403],
    [{ orderSubmitted: false }, 400],
    [{ allowedScopes: ['trade', 'broker', 'compute', 'portfolio', 'portfolio'] }, 400],
  ]) {
    const response = await f.post(read, { ...refresh, ...patch });
    assert.equal(response.status, code, await response.text());
  }
  assert.equal((await f.post(read + '?accountId=DU2', refresh)).status, 400);
  assert.equal(f.state.reads, 0);
  assert.equal(f.service.modelTools(['trade']).length, 10);
});
test('review details appear only in the selected session and cannot be approved by another browser, text, replay or query', async (t) => {
  const f = await setup(t);
  await f.select();
  const s = await f.status();
  assert.equal(s.phase, 'NOT_TRACKED');
  assert.equal(s.observation.source, 'SYNTHETIC_FIXTURE');
  const response = await f.post(url + 'review', startRequest(s));
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const card = await f.ok(response);
  assert.equal(card.decision.action, 'START');
  assert.doesNotMatch(
    JSON.stringify(card),
    /PRIVATE-NOT-EXPORTED|1001|humanSessionId|brokerSession/,
  );
  assert.equal(
    (await f.post(url + 'confirm', { ...sign(card), humanConfirmed: 'I agree' })).status,
    400,
  );
  assert.equal((await f.post(url + 'confirm?amount=300', sign(card))).status, 400);
  const other = await f.other();
  await f.select('DU1', 0, other);
  const invalid = await other.post(url + 'confirm', sign(card));
  assert.equal(invalid.status, 403);
  assert(!(await invalid.text()).includes(card.challengeId));
  assert.equal(f.store.list('fundingDecision').length, 0);
  f.state.t += 1024;
  const result = await f.ok(await f.post(url + 'confirm', sign(card)));
  assert.equal(result.phase, 'ACTIVE');
  assert.equal(result.trackingRevision, 1);
  assert.equal(result.orderSubmitted || result.moneyTransferred, false);
  assert.equal((await f.post(url + 'confirm', sign(card))).status, 403);
  const next = await f.ok(await f.post(read, { ...grant, refresh: false }));
  assert.deepEqual(next, result);
  assert(!JSON.stringify(result).includes(card.challengeId));
  assert.equal(f.state.reads, 1);
  for (const k of ['tradeIntent', 'paperOrder', 'paperAccount', 'paperFill'])
    assert.deepEqual(f.store.list(k), []);
});
test('funding release, account round trip and expiry leave no plan or approval changes', async (t) => {
  const f = await setup(t);
  await f.select();
  const a = await f.review('150000');
  assert.equal(a.decision.planWillPause, true);
  const { accountId, selectionRevision, challengeId } = a;
  const released = await f.ok(
    await f.post(url + 'release', { accountId, selectionRevision, challengeId }),
  );
  assert.equal(released.released, true);
  assert.equal((await f.post(url + 'confirm', sign(a))).status, 403);
  const b = await f.review();
  f.state.t += 120000;
  assert.equal((await f.post(url + 'confirm', sign(b))).status, 403);
  const c = await f.review();
  await f.select('DU2', 1);
  assert.equal((await f.post(url + 'confirm', sign(c))).status, 403);
  const v = await f.ok(
    await f.post(read, { ...grant, refresh: false, accountId: 'DU2', selectionRevision: 2 }),
  );
  assert.equal(v.phase, 'NO_PLAN');
  assert.doesNotMatch(JSON.stringify(v), /DU1|100000/);
  await f.select('DU1', 2);
  assert.equal((await f.post(url + 'confirm', sign(c))).status, 409);
  assert.equal((await f.post(url + 'confirm', { ...sign(c), selectionRevision: 3 })).status, 403);
  assert.equal(f.store.list('fundingDecision').length, 0);
  assert.equal(f.store.require('strategyAllocation', a.decision.planId).state, 'ACTIVE');
});
test('late snapshots are cancelled on account change and never reach local tracking history', async (t) => {
  const f = await setup(t);
  await f.select();
  const start = Promise.withResolvers();
  const end = Promise.withResolvers();
  f.state.delay = () => {
    start.resolve();
    return end.promise;
  };
  const pending = f.post(read, refresh);
  await start.promise;
  await f.select('DU2', 1);
  end.resolve();
  const response = await pending;
  assert([409, 499].includes(response.status));
  assert.doesNotMatch(await response.text(), /PRIVATE|1000000|snapshotId/);
  for (const k of ['snapshot', 'fundingTracking', 'fundingDecision', 'tradeIntent'])
    assert.deepEqual(f.store.list(k), []);
});
test('without a local plan explicit refresh never accesses the provider', async (t) => {
  const f = await setup(t, false);
  await f.select();
  const empty = await f.ok(await f.post(read, { ...grant, refresh: false }));
  assert.equal(empty.phase, 'NO_PLAN');
  assert.equal(empty.observation, null);
  assert.equal((await f.post(read, refresh)).status, 403);
  assert.equal(f.state.reads, 0);
});

const local = { ...grant, refresh: false };
const protect = '/api/execution-budgets/check';
async function aligned(t, policy = budget) {
  const f = await setup(t);
  await f.select();
  const first = await f.status();
  const old = await f.ok(await f.post(url + 'review', startRequest(first)));
  await f.ok(await f.post('/api/execution-budgets', policy, 'PUT'));
  f.state.t += 1000;
  const risk = await f.ok(await f.post(protect, check));
  const saved = await f.ok(await f.post(read, local));
  return {
    ...f,
    first,
    old,
    risk,
    saved,
    adopt: { ...local, useProtection: saved.protectionOffer },
  };
}
test('a human may explicitly align tracking with the newer checked protection snapshot without another broker request or approval', async (t) => {
  const f = await aligned(t);
  assert.equal(f.risk.status, 'CHECKED');
  assert.deepEqual(f.saved.issues, ['TRACKING_READ_CHANGED']);
  assert.equal(f.saved.observation, null);
  const offer = f.saved.protectionOffer;
  assert.ok(offer);
  assert.notEqual(offer.snapshotId, f.first.observation.snapshotId);
  assert.equal(offer.receivedAt, f.risk.receivedAt);
  assert.equal(f.store.require('fundingRead', 'DU1').snapshotId, f.first.observation.snapshotId);
  const result = await f.ok(await f.post(read, f.adopt));
  assert.equal(result.phase, 'NOT_TRACKED');
  assert.equal(result.observation.snapshotId, offer.snapshotId);
  assert.equal(result.protectionOffer, undefined);
  assert.equal(result.moneyTransferred || result.tradingAuthority || result.orderSubmitted, false);
  assert.equal((await f.post(read, f.adopt)).status, 409);
  assert.notEqual((await f.post(url + 'confirm', sign(f.old))).status, 200);
  assert.equal(f.store.list('fundingDecision').length, 0);
  const newCard = await f.ok(await f.post(url + 'review', startRequest(result)));
  assert.equal((await f.ok(await f.post(url + 'confirm', sign(newCard)))).phase, 'ACTIVE');
  assert.deepEqual(await f.ok(await f.post(protect, { ...check, refresh: false })), f.risk);
  assert.equal(f.state.reads, 2);
  assert.equal(f.store.list('tradeIntent').length, 0);
});

test('only the browser and current account selection that requested both reads can accept the exact offer', async (t) => {
  const f = await aligned(t);
  const other = await f.other();
  await f.select('DU1', 0, other);
  assert.equal((await other.ok(await other.post(read, local))).protectionOffer, undefined);
  assert.equal((await other.post(read, f.adopt)).status, 409);
  const offer = f.adopt.useProtection;
  for (const [patch, code] of [
    [{ refresh: true }, 400],
    [{ allowedScopes: ['trade', 'compute'] }, 403],
    [{ allowedScopes: [...grant.allowedScopes, 'files'] }, 409],
    [{ useProtection: { ...offer, snapshotId: f.first.observation.snapshotId } }, 409],
    [{ useProtection: { ...offer, source: 'IBKR_PAPER_READ' } }, 409],
    [{ useProtection: { ...offer, expiresAt: '2099-01-01T00:00:00Z' } }, 409],
    [{ useProtection: { ...offer, orderSubmitted: true } }, 400],
    [{ useProtection: { ...offer, fingerprint: '0'.repeat(64) } }, 409],
  ])
    assert.equal((await f.post(read, { ...f.adopt, ...patch })).status, code);
  await f.select('DU2', 1);
  await f.select('DU1', 2);
  assert.equal((await f.post(read, f.adopt)).status, 409);
  assert.equal((await f.post(read, { ...f.adopt, selectionRevision: 3 })).status, 409);
  const changed = await f.ok(await f.post(read, { ...local, selectionRevision: 3 }));
  assert.equal(changed.protectionOffer, undefined);
  assert.equal(f.store.require('fundingRead', 'DU1').snapshotId, f.first.observation.snapshotId);
  assert.equal(f.store.list('fundingDecision').length, 0);
  assert.equal(f.state.reads, 2);
  assert.doesNotMatch(
    JSON.stringify(f.saved),
    /selectionKey|humanSessionId|PRIVATE-NOT-EXPORTED|sourceKey/,
  );
});

test('hitting a stop, an in-flight refresh or a new review invalidates the entire prior choice', async (t) => {
  const hit = await aligned(t, {
    ...budget,
    protection: { ...budget.protection, pauseAtNavMinor: '1000000' },
  });
  assert.equal(hit.risk.stop, 'NAV_FLOOR');
  assert.equal(hit.saved.protectionOffer, undefined);
  const f = await aligned(t);
  const start = Promise.withResolvers();
  const done = Promise.withResolvers();
  f.state.delay = () => {
    start.resolve();
    return done.promise;
  };
  const pending = f.post(protect, check);
  await start.promise;
  assert.equal((await f.post(read, f.adopt)).status, 409);
  assert.equal((await f.ok(await f.post(read, local))).protectionOffer, undefined);
  done.resolve();
  assert.equal((await f.ok(await pending)).status, 'CHECKED');
  const replacement = (await f.ok(await f.post(read, local))).protectionOffer;
  assert.ok(replacement);
  assert.notEqual(replacement.snapshotId, f.adopt.useProtection.snapshotId);
  assert.equal((await f.post(read, f.adopt)).status, 409);
  const result = await f.ok(await f.post(read, { ...local, useProtection: replacement }));
  assert.equal(result.observation.snapshotId, replacement.snapshotId);
  assert.equal(f.state.reads, 3);
  assert.equal(f.store.list('fundingDecision').length, 0);
});

test('a first protected snapshot also requires explicit reuse and cannot stand in for a confirmed funding decision', async (t) => {
  const f = await setup(t);
  await f.select();
  await f.ok(await f.post('/api/execution-budgets', budget, 'PUT'));
  await f.ok(await f.post(protect, check));
  const held = await f.ok(await f.post(read, local));
  assert.equal(held.observation, null);
  assert.ok(held.protectionOffer);
  assert.equal(f.store.list('fundingRead').length, 0);
  const forged = { ...startRequest(held), snapshotId: held.protectionOffer.snapshotId };
  assert.equal((await f.post(url + 'review', forged)).status, 409);
  const next = await f.ok(await f.post(read, { ...local, useProtection: held.protectionOffer }));
  assert.equal(next.observation.snapshotId, held.protectionOffer.snapshotId);
  assert.equal(next.phase, 'NOT_TRACKED');
  assert.equal(f.state.reads, 1);
  assert.equal(f.store.list('fundingDecision').length, 0);
  assert.equal(f.store.list('tradeIntent').length, 0);
});
