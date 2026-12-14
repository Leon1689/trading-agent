import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';

import { browserSession } from './paper-session-fixture.js';
import { instant } from '../../../packages/trading/test/execution-protection-fixture.js';
import {
  paperConfig,
  paperHarness,
  bind,
  approveCard,
  seedPaper,
} from '../../../packages/trading/test/paper-amendment-fixture.js';
import { TradeFlow } from '../../../packages/infrastructure/src/order-host.ts';

const path = '/api/human/amendments/';
async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'amend-http-'));
  let clock = Date.parse(instant);
  const now = () => clock;
  const runtime = await createStandaloneRuntime({
    home,
    config: paperConfig(),
    now,
    runner: async () => assert.fail('No model'),
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const store = runtime.service.store;
  const { state, gateway } = paperHarness(now);
  runtime.service.trades = new TradeFlow(store, runtime.config, { gateway, now });
  const orders = runtime.service.trades.application;
  const row = await seedPaper(orders);
  state.closed = true;
  const user = await browserSession(runtime);
  const other = () => browserSession(runtime, user.app);
  const select = (accountId = 'DU1', revision = 0, u = user) =>
    u.post('/api/session/account-selection', { accountId, revision }).then(u.ok);
  const input = (selection = 1) => bind(orders.get(row.id), selection);
  const status = () => user.post(path + 'status', input()).then(user.ok);
  const review = (action = 'MODIFY') =>
    user
      .post(path + 'review', {
        ...input(),
        action,
        ...(action === 'MODIFY' ? { targetLimit: '99.99' } : {}),
      })
      .then(user.ok);
  const confirm = (card) => user.post(path + 'confirm', approveCard(card)).then(user.ok);
  return {
    ...user,
    other,
    orders,
    store,
    state,
    row,
    review,
    confirm,
    status,
    select,
    input,
    tick: (ms) => {
      clock += ms;
    },
    service: runtime.service,
  };
}
test('PAPER amendment routes expose no capability to unauthenticated or cross-account callers and reject query overrides', async (t) => {
  const f = await setup(t);
  for (const name of ['status', 'confirm', 'review', 'release', 'reconcile']) {
    assert.equal((await f.request(path + name, { method: 'POST' })).status, 401);
    assert.equal(
      (await f.post(path + name, f.input(), 'POST', { 'x-trading-csrf': 'invalid' })).status,
      403,
    );
    assert.equal(
      (await f.post(path + name, f.input(), 'POST', { origin: 'https://example.invalid' })).status,
      403,
    );
  }
  assert.equal((await f.post(path + 'status', f.input())).status, 409);
  await f.select();
  for (const [patch, code] of [
    [{ accountId: 'DU2' }, 403],
    [{ accountId: 'U100' }, 400],
    [{ selectionRevision: 2 }, 409],
    [{ revision: 1 }, 409],
    [{ humanReviewed: false }, 400],
    [{ actor: 'human' }, 400],
    [{ environment: 'LIVE' }, 400],
  ]) {
    const r = await f.post(path + 'status', { ...f.input(), ...patch });
    assert.equal(r.status, code, await r.text());
  }
  assert.equal((await f.post(path + 'status?actor=human', f.input())).status, 400);
  assert.equal((await f.status()).canAmend, true);
  assert.equal(f.state.inspects + f.state.estimates + f.state.writes.length, 0);
  const tools = f.service.modelTools(['trade', 'broker']);
  assert.equal(tools.length, 10);
  for (const tool of tools) assert.doesNotMatch(tool.name, /confirm|amend|reply/);
});
test('PAPER price change needs an exact browser approval followed by a separate independent observation', async (t) => {
  const f = await setup(t);
  await f.select();
  const v = await f.post(path + 'review', { ...f.input(), action: 'MODIFY', targetLimit: '99.99' });
  assert.equal(v.headers.get('cache-control'), 'no-store');
  const card = await f.ok(v);
  assert.equal(card.environment, 'PAPER');
  assert.equal(card.newOrder, false);
  assert.equal(card.changesQuantity, false);
  const another = await f.other();
  await f.select('DU1', 0, another);
  const a = await another.post(path + 'confirm', approveCard(card));
  assert.equal(a.status, 403);
  assert(!(await a.text()).includes(card.challengeId));
  for (const patch of [
    { acknowledgeWorkingOrder: false },
    { humanConfirmed: 'yes' },
    { targetLimit: '1' },
    { replyId: 'x' },
    { actor: 'human' },
  ]) {
    assert.equal((await f.post(path + 'confirm', { ...approveCard(card), ...patch })).status, 400);
  }
  assert.equal(f.state.writes.length, 0);
  const sent = await f.confirm(card);
  assert.equal(sent.amendment.stage, 'ACKNOWLEDGED');
  assert.equal((await f.post(path + 'confirm', approveCard(card))).status, 403);
  assert.equal((await f.post(path + 'reconcile', f.input())).status, 409);
  assert.equal(f.state.writes.length, 1);
  f.state.orders.get('901').limitPrice = '99.99';
  const seen = await f.ok(await f.post(path + 'reconcile', f.input()));
  assert.equal(seen.amendment.stage, 'OBSERVED');
  const inbox = await f.ok(await f.get('/api/inbox'));
  const [row] = inbox.orders;
  assert.equal(row.fields.limitPrice, '99.99');
  assert.equal(row.revision, seen.revision);
  assert(!JSON.stringify(inbox).includes(card.challengeId));
  assert.equal(f.state.submits, 1);
  assert.deepEqual(f.store.list('paperFill'), []);
});
test('amendment challenge release, expiry and switching away then back invalidate the old confirmation', async (t) => {
  const f = await setup(t);
  await f.select();
  const first = await f.review();
  const { acknowledgeWorkingOrder: _w, humanConfirmed: _h, ...args } = approveCard(first);
  assert.equal((await f.ok(await f.post(path + 'release', args))).released, true);
  assert.equal((await f.post(path + 'confirm', approveCard(first))).status, 403);
  const expired = await f.review();
  f.tick(120000);
  assert.equal((await f.post(path + 'confirm', approveCard(expired))).status, 403);
  const old = await f.review();
  await f.select('DU2', 1);
  assert.equal((await f.post(path + 'confirm', approveCard(old))).status, 403);
  await f.select('DU1', 2);
  assert.equal((await f.post(path + 'confirm', approveCard(old))).status, 409);
  assert.equal(
    (await f.post(path + 'confirm', { ...approveCard(old), selectionRevision: 3 })).status,
    403,
  );
  assert.equal(f.state.writes.length, 0);
});
test('selection changes during the final broker check abort before a reservation or amendment', async (t) => {
  const f = await setup(t);
  await f.select();
  const card = await f.review();
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.state.waitInspect = () => {
    entered.resolve();
    return release.promise;
  };
  const pending = f.post(path + 'confirm', approveCard(card));
  await entered.promise;
  await f.select('DU2', 1);
  release.resolve();
  const r = await pending;
  assert([409, 499].includes(r.status));
  assert(!(await r.text()).includes(card.challengeId));
  assert.equal(f.state.writes.length, 0);
  assert.equal(f.orders.get(f.row.id).revision, f.row.revision);
});
test('amendment warnings are separate from ordinary order replies and private reply IDs never reach public views', async (t) => {
  const f = await setup(t);
  await f.select();
  f.state.response = [{ id: 'not-exported', message: ['Synthetic price warning'] }];
  const result = await f.confirm(await f.review());
  const card = await f.review('ACCEPT');
  const inbox = await f.ok(await f.get('/api/inbox'));
  assert(!JSON.stringify({ card, result, inbox }).includes('not-exported'));
  assert.deepEqual(card.warningMessages, ['Synthetic price warning']);
  assert.equal(f.state.reply.length, 0);
  const reply = await f.confirm(card);
  assert.equal(reply.amendment.stage, 'ACKNOWLEDGED');
  assert.deepEqual(f.state.reply, [['not-exported', true]]);
  assert.equal(f.state.writes.length, 1);
  assert.equal(f.state.submits, 1);
});
