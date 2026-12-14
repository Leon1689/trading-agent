import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { browserSession } from './paper-session-fixture.js';
import {
  instant,
  accountProvider,
  sample,
} from '../../../packages/trading/test/execution-protection-fixture.js';
import {
  fxSelection,
  fxIntent,
  fxApproval,
  fxRelease,
  fxFixture,
  conversionConfig,
  question,
  endpoints as e,
  filled,
} from '../../../packages/trading/test/paper-conversion-fixture.js';
import { TradeFlow } from '../../../packages/infrastructure/src/order-host.ts';
const path = '/api/human/conversions/';
async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'fx-http-'));
  let clock = Date.parse(instant);
  const now = () => clock;
  const config = conversionConfig();
  const providers = accountProvider(async () => sample());
  const runtime = await createStandaloneRuntime({
    home,
    config,
    providers,
    now,
    runner: async () => assert.fail('no model'),
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { force: true, recursive: true });
  });
  const store = runtime.service.store;
  const { state, gateway } = fxFixture(now, runtime.config);
  runtime.service.trades = new TradeFlow(store, runtime.config, {
    gateway,
    now,
    readAccounts: () => runtime.service.providers.readAccountIds(),
    guardBrokerRead: runtime.service.brokerReadConnection.guardBrokerRead,
  });
  const user = await browserSession(runtime);
  const other = () => browserSession(runtime, user.app);
  const select = (accountId = 'DU1', revision = 0, u = user) =>
    u.post('/api/session/account-selection', { accountId, revision }).then(u.ok);
  const request = (name, data, u = user) => u.post(path + name, data);
  const send = (name, data, u = user) => request(name, data, u).then(u.ok);
  const status = () => send('status', fxSelection);
  const ticket = { ...fxSelection, ...fxIntent, revision: 0 };
  const review = () => send('review', ticket);
  const confirm = (card) => send('confirm', fxApproval(card));
  const key = (s) => ({
    ...fxSelection,
    revision: s.revision,
    conversionId: s.latest.conversionId,
  });
  return {
    ...user,
    select,
    other,
    call: request,
    send,
    status,
    review,
    confirm,
    key,
    state,
    ticket,
    store,
    service: runtime.service,
    tick: (ms) => (clock += ms),
  };
}
test('only explicit human account selection, CSRF and all scopes may reach a conversion preview', async (t) => {
  const f = await setup(t);
  for (const name of ['status', 'review', 'release', 'confirm', 'reconcile']) {
    assert.equal((await f.request(path + name, { method: 'POST' })).status, 401);
    for (const headers of [{ 'x-trading-csrf': 'invalid' }, { origin: 'https://example.invalid' }])
      assert.equal((await f.post(path + name, fxSelection, 'POST', headers)).status, 403);
  }
  assert.equal((await f.call('status', fxSelection)).status, 409);
  await f.select();
  for (const [patch, code] of [
    [{ accountId: 'U1' }, 400],
    [{ accountId: 'DU2' }, 403],
    [{ selectionRevision: 5 }, 409],
    [{ actor: 'human' }, 400],
    [{ environment: 'LIVE' }, 400],
    [{ allowedScopes: ['trade'] }, 403],
  ]) {
    const v = await f.call('status', { ...fxSelection, ...patch });
    assert.equal(v.status, code, await v.text());
  }
  assert.equal((await f.call('status?actor=human', fxSelection)).status, 400);
  assert((await f.status()).canConvert);
  const tools = f.service.modelTools(fxSelection.allowedScopes);
  assert.equal(tools.length, 10);
  for (const tool of tools) assert.doesNotMatch(tool.name, /convert|confirm|currency|reply/);
  assert.deepEqual(f.state.calls, []);
});
test('a currency card is one-use and private, with acknowledgement and observed fills carrying no approval capability', async (t) => {
  const f = await setup(t);
  await f.select();
  const res = await f.call('review', f.ticket);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const card = await f.ok(res);
  assert.equal(card.basis.estimatedCreditMinor, '8000');
  const other = await f.other();
  await f.select('DU1', 0, other);
  const stolen = await f.call('confirm', fxApproval(card), other);
  assert.equal(stolen.status, 403);
  assert(!(await stolen.text()).includes(card.challengeId));
  for (const patch of [
    { acknowledgeMarket: false },
    { humanConfirmed: 'true' },
    { actor: 'human' },
    { orderId: '42' },
    { debitMinor: '100' },
    { replyId: 'message' },
  ]) {
    assert.equal((await f.call('confirm', { ...fxApproval(card), ...patch })).status, 400);
  }
  const sent = await f.confirm(card);
  assert.equal(sent.latest.stage, 'ACKNOWLEDGED');
  assert.equal((await f.call('confirm', fxApproval(card))).status, 403);
  const key = f.key(sent);
  assert.equal((await f.call('reconcile', key)).status, 409);
  f.state.observed = filled;
  const seen = await f.send('reconcile', key);
  assert.equal(seen.latest.stage, 'FILLED');
  assert(!seen.latest.settled);
  const inbox = await f.ok(await f.get('/api/inbox'));
  assert(!JSON.stringify({ inbox, sent, seen }).includes(card.challengeId));
  assert(!JSON.stringify(inbox).includes(card.clientOrderId));
  assert.equal(f.state.actions.length, 1);
  assert.deepEqual(f.store.list('paperFill'), []);
});
test('release, expiry and switching away and back prevent currency approval reuse', async (t) => {
  const f = await setup(t);
  await f.select();
  const card = await f.review();
  assert((await f.send('release', fxRelease(card))).released);
  assert.equal((await f.call('confirm', fxApproval(card))).status, 403);
  const old = await f.review();
  f.tick(30000);
  assert.equal((await f.call('confirm', fxApproval(old))).status, 403);
  const moved = await f.review();
  await f.select('DU2', 1);
  assert.equal((await f.call('confirm', fxApproval(moved))).status, 403);
  const disabled = await f.send('status', {
    ...fxSelection,
    selectionRevision: 2,
    accountId: 'DU2',
  });
  assert.equal(disabled.issue, 'DISABLED');
  assert(!disabled.limit);
  await f.select('DU1', 2);
  assert.equal(
    (await f.call('confirm', { ...fxApproval(moved), selectionRevision: 3 })).status,
    403,
  );
  assert.equal(f.state.actions.length, 0);
});
test('switching the selected account during final market verification cancels before submission', async (t) => {
  const f = await setup(t);
  await f.select();
  const card = await f.review();
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.state.patch = async (_, q) => {
    if (q.path === e.estimate) {
      entered.resolve();
      await release.promise;
    }
  };
  const result = f.call('confirm', fxApproval(card));
  await entered.promise;
  try {
    await f.select('DU2', 1);
  } finally {
    release.resolve();
  }
  const r = await result;
  assert([409, 499].includes(r.status), String(r.status));
  assert(!(await r.text()).includes(card.challengeId));
  assert.equal(f.state.actions.length, 0);
  assert.deepEqual(f.store.list('paperConversionEvent'), []);
});
test('individual warnings and cancellations are separately approved without exposing reply identifiers', async (t) => {
  const f = await setup(t);
  await f.select();
  f.state.first = question;
  const result = await f.confirm(await f.review());
  const card = await f.send('review', { ...f.key(result), action: 'ACCEPT' });
  assert.deepEqual(card.warnings, question[0].message);
  assert(!JSON.stringify({ card, result }).includes('private-message'));
  const sent = await f.confirm(card);
  f.state.observed = {};
  const working = await f.send('reconcile', f.key(sent));
  assert(working.canCancel);
  const cancel = await f.send('review', { ...f.key(working), action: 'CANCEL' });
  assert.equal(cancel.orderId, '191');
  assert.equal(f.state.actions.length, 2);
  assert.equal((await f.confirm(cancel)).latest.stage, 'CANCEL_PENDING');
  f.state.observed = { status: 'Cancelled', remainingQuantity: '0' };
  const final = await f.send('reconcile', f.key(await f.status()));
  assert.equal(final.latest.stage, 'CANCELLED');
  assert.equal(final.prior24hMinor, '0');
  assert.deepEqual(
    f.state.actions.map((x) => x.method),
    ['POST', 'POST', 'DELETE'],
  );
});

test('disconnecting the real read gate while a preview is pending aborts the read and invalidates earlier proof', async (t) => {
  const f = await setup(t);
  await f.select();
  const old = await f.review();
  const start = Promise.withResolvers();
  const done = Promise.withResolvers();
  f.state.patch = async (_, q) => {
    if (q.path === e.ledger) {
      start.resolve();
      await done.promise;
    }
  };
  const second = f.call('review', f.ticket);
  await start.promise;
  try {
    const revoked = await f.post('/api/human/broker-read/disconnect', {
      revision: 0,
      humanReviewed: true,
      allowedScopes: ['broker'],
    });
    assert.equal(revoked.status, 200);
  } finally {
    done.resolve();
  }
  const out = await second;
  assert.equal(out.status, 409);
  assert(!JSON.stringify(await out.json()).includes(old.challengeId));
  assert.equal((await f.status()).issue, 'DISABLED');
  assert.equal((await f.call('confirm', fxApproval(old))).status, 403);
  assert.equal(f.state.actions.length, 0);
});
