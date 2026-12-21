import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { createConditionalWorkspaceAdapter } from '../../../packages/infrastructure/src/conditional-workspace-adapter.ts';
import { ConditionalWorkspacePageSchema } from '../../../packages/contracts/src/conditional-workspace.ts';
const at = Date.parse('2026-12-12T00:00:00Z');
const scopes = ['portfolio', 'compute'];
const order = {
  symbol: 'AAA',
  assetClass: 'STOCK',
  side: 'SELL',
  positionEffect: 'CLOSE',
  quantity: 2,
  type: 'LIMIT',
  limitPrice: '89.00',
  currency: 'USD',
  timeInForce: 'GTC',
  session: 'REGULAR',
  estimatedFees: '1.00',
  contract: null,
};
const create = (patch = {}) => ({
  allowedScopes: scopes,
  acknowledgedLocalOnly: true,
  input: {
    name: 'Synthetic OCO',
    kind: 'OCO',
    maxAgeMs: 300000,
    expiresAt: '2026-12-13T00:00:00Z',
    legs: [
      { type: 'STOP_LIMIT', triggerPrice: '90', order },
      { type: 'TAKE_PROFIT_LIMIT', triggerPrice: '110', order: { ...order, limitPrice: '111.00' } },
    ],
    ...patch,
  },
});
const evaluate = (record, patch = {}) => ({
  allowedScopes: scopes,
  acknowledgedLocalOnly: true,
  input: {
    revision: record.revision,
    eventId: 'event-1',
    quote: {
      symbol: 'AAA',
      assetClass: 'STOCK',
      currency: 'USD',
      priceUnit: 'USD_PER_SHARE',
      contract: null,
      price: '90',
      asOf: new Date(at).toISOString(),
      source: 'EXPLICIT_SYNTHETIC',
      synthetic: true,
      ...patch,
    },
  },
});
async function fixture(t, studyOverrides = {}) {
  const home = mkdtempSync(join(tmpdir(), 'conditional-workspace-'));
  let clock = at;
  const runtime = await createStandaloneRuntime({
    home,
    now: () => clock,
    config: { scheduler: { enabled: false } },
    runner: async () => assert.fail('No model'),
  });
  runtime.service.execute = runtime.service.compatibility.execute = () =>
    assert.fail('No legacy dispatcher');
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:3100';
  const ports = createApiPorts(runtime);
  const app = createTradingApi({
    ports: { ...ports, orderStudies: { ...ports.orderStudies, ...studyOverrides } },
    security: {
      origin,
      launchToken: 'synthetic-condition-workspace-test-token-only',
      now: () => at,
    },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const auth = await raw('/auth?token=synthetic-condition-workspace-test-token-only');
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const session = await raw('/api/session', { headers: { cookie } });
  const csrf = (await session.json()).data.csrfToken;
  const write = (path, input, extra = {}) =>
    raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'x-trading-csrf': csrf,
        'content-type': 'application/json',
        ...extra,
      },
      body: JSON.stringify(input),
    });
  const data = async (response) => {
    assert(response.ok, await response.clone().text());
    return (await response.json()).data;
  };
  return {
    runtime,
    write,
    data,
    raw,
    advance: (ms) => {
      clock += ms;
    },
  };
}
test('actual Hono conditional workflow preserves OCO mutual exclusion and idempotency without a token, approval or broker action', async (t) => {
  const f = await fixture(t);
  const ledger = f.runtime.ledger.view();
  const record = await f.data(await f.write('/api/human/local-conditions', create()));
  const path = `/api/human/local-conditions/${record.id}/evaluate`;
  const first = await f.data(await f.write(path, evaluate(record)));
  assert.equal(first.condition.status, 'TRIGGERED');
  assert.deepEqual(
    first.condition.legs.map((x) => x.status),
    ['TRIGGERED', 'CANCELLED_BY_OCO'],
  );
  assert.equal(first.condition.triggerQuote.source, 'EXPLICIT_SYNTHETIC');
  assert.equal(first.confirmationTokenAvailable, false);
  assert.equal(first.draft.status, 'DRAFT');
  assert.equal(first.draft.executionEnabled, false);
  assert.equal(first.draft.confirmationToken, undefined);
  assert.equal(first.orderSubmitted, false);
  assert(!JSON.stringify(first).includes('tokenHash'));
  const again = await f.data(await f.write(path, evaluate(record)));
  assert.equal(again.repeated, true);
  assert.equal(again.draft.id, first.draft.id);
  assert.equal((await f.write(path, evaluate(record, { price: '91' }))).status, 409);
  const page = await f.data(
    await f.write('/api/local-conditions/query', { allowedScopes: scopes }),
  );
  assert.equal(ConditionalWorkspacePageSchema.parse(page).items.length, 1);
  assert.equal(page.capabilities.brokerOco, 'BLOCKED');
  assert.equal(page.capabilities.automaticEvaluation, false);
  assert.equal(
    (
      await f.write(`/api/human/local-paper/${first.draft.id}/confirm`, {
        challengeId: 'x'.repeat(40),
      })
    ).status,
    403,
  );
  assert.equal(f.runtime.service.store.list('order').length, 1);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  assert.equal(f.runtime.service.store.list('paperAccount').length, 0);
  assert.deepEqual(f.runtime.ledger.view(), ledger);
});
test('conditional HTTP refuses auth/CSRF/scope/unknown keys and conflicting or stale quotes without persisting drafts', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.raw('/api/local-conditions/query', { method: 'POST' })).status, 401);
  assert.equal(
    (await f.write('/api/human/local-conditions', create(), { 'x-trading-csrf': 'forged' })).status,
    403,
  );
  assert.equal(
    (await f.write('/api/human/local-conditions', { ...create(), allowedScopes: ['compute'] }))
      .status,
    403,
  );
  assert.equal(
    (await f.write('/api/human/local-conditions', { ...create(), submit: true })).status,
    400,
  );
  assert.equal(
    (await f.write('/api/human/local-conditions', { ...create(), acknowledgedLocalOnly: false }))
      .status,
    400,
  );
  assert.equal(f.runtime.service.store.list('conditionOrder').length, 0);
  const record = await f.data(await f.write('/api/human/local-conditions', create()));
  for (const patch of [
    { symbol: 'WRONG' },
    { asOf: '2026-12-11T00:00:00Z' },
    { price: '90.001' },
    { priceUnit: 'USD_PER_UNDERLYING_UNIT' },
  ])
    assert.equal(
      (await f.write(`/api/human/local-conditions/${record.id}/evaluate`, evaluate(record, patch)))
        .status,
      400,
    );
  assert.equal(f.runtime.service.store.list('order').length, 0);
  const cancel = await f.data(
    await f.write(`/api/human/local-conditions/${record.id}/cancel`, {
      revision: record.revision,
      allowedScopes: scopes,
    }),
  );
  assert.equal(cancel.status, 'CANCELLED');
  assert.equal(
    (await f.write(`/api/human/local-conditions/${record.id}/evaluate`, evaluate(record))).status,
    409,
  );
});
test('condition pages are bounded, source identity is retained on reread and expiry creates no draft', async (t) => {
  const f = await fixture(t);
  const records = [];
  for (let i = 0; i < 3; i++)
    records.push(
      await f.data(await f.write('/api/human/local-conditions', create({ name: `row-${i}` }))),
    );
  const first = await f.data(
    await f.write('/api/local-conditions/query', { allowedScopes: scopes, limit: 2 }),
  );
  const next = await f.data(
    await f.write('/api/local-conditions/query', { allowedScopes: scopes, limit: 2, offset: 2 }),
  );
  assert.equal(first.items.length, 2);
  assert.equal(first.hasMore, true);
  assert.equal(next.items.length, 1);
  assert.equal(next.hasMore, false);
  assert.equal(new Set([...first.items, ...next.items].map((x) => x.id)).size, 3);
  f.advance(86400001);
  const expired = await f.data(
    await f.write(
      `/api/human/local-conditions/${records[0].id}/evaluate`,
      evaluate(records[0], { asOf: new Date(at + 86400001).toISOString() }),
    ),
  );
  assert.equal(expired.reason, 'EXPIRED');
  assert.equal(expired.matched, false);
  assert.equal(expired.draft, undefined);
  assert.equal(f.runtime.service.store.list('order').length, 0);
});
test('new HTTP projection fails atomically on inconsistent identity and never leaks historical metadata or generated tokens', async (t) => {
  const f = await fixture(t);
  const conditions = f.runtime.service.conditions;
  const store = f.runtime.service.store;
  const context = { authority: 'HUMAN_UI', signal: new AbortController().signal };
  const adapter = createConditionalWorkspaceAdapter({ store, conditions });
  const record = adapter.create(create(), context);
  store.put(
    'conditionOrder',
    record.id,
    {
      ...record,
      privateExtra: 'retained source metadata',
      confirmationToken: 'sensitive-old-token',
    },
    record.revision,
  );
  const raw = store.require('conditionOrder', record.id);
  const page = adapter.read({ allowedScopes: scopes }, context);
  assert(!JSON.stringify(page).includes('sensitive-old-token'));
  assert(!JSON.stringify(page).includes('retained source metadata'));
  assert.equal(store.require('conditionOrder', record.id).privateExtra, raw.privateExtra);
  const broken = createConditionalWorkspaceAdapter({
    store,
    conditions: {
      ...conditions,
      create: (input) => ({ ...conditions.create(input), symbol: 'OTHER' }),
    },
  });
  const before = store.list('conditionOrder').length;
  assert.throws(() => broken.create(create(), context), { code: 'CONDITION_RECORD_INVALID' });
  assert.equal(store.list('conditionOrder').length, before);
  const badResult = createConditionalWorkspaceAdapter({
    store,
    conditions: {
      ...conditions,
      evaluate: (input, validate) =>
        conditions.evaluate(input, (result) => validate({ ...result, orderSubmitted: true })),
    },
  });
  assert.throws(() => badResult.evaluate(record.id, evaluate(raw), context), {
    code: 'CONDITION_RESULT_INVALID',
  });
  assert.equal(store.list('order').length, 0);
  assert.equal(store.require('conditionOrder', record.id).status, 'ARMED');
  assert.equal(store.list('conditionEvaluation').length, 0);
  const stopped = new AbortController();
  stopped.abort();
  assert.throws(() => adapter.create(create(), { authority: 'HUMAN_UI', signal: stopped.signal }), {
    name: 'AbortError',
  });
  assert.equal(store.list('conditionOrder').length, before);
});

import {
  access as studyAccess,
  study,
  combo,
  event as studyEvent,
  quote,
  optionQuote,
  mutation as studyMutation,
} from '../../../packages/trading/test/order-study-fixture.js';
const studies = '/api/human/order-studies/';
test('Hono order study checks the full mixed structure without dispatching, authorizing or preparing a broker order', async (t) => {
  const f = await fixture(t);
  const ledger = f.runtime.ledger.view();
  const request = study(combo);
  const row = await f.data(await f.write(studies + 'create', request));
  assert.equal(row.capability.status, 'BLOCKED');
  assert.equal(row.capability.configured, false);
  assert.equal(row.capability.accountListed, false);
  assert.equal(row.capability.brokerTriggers, 'NONE');
  const input = studyEvent(row, [quote, optionQuote]);
  assert.equal(
    (
      await f.write(studies + 'check', {
        ...input,
        observation: { ...input.observation, prices: [quote] },
      })
    ).status,
    409,
  );
  const result = await f.data(await f.write(studies + 'check', input));
  assert.equal(result.record.last.cashFlowAfterFeesMinor, '-20125');
  assert.deepEqual(await f.data(await f.write(studies + 'check', input)), result);
  assert.equal((await f.write(studies + 'cancel', studyMutation(result))).status, 409);
  const read = await f.data(await f.write(studies + 'query', { ...studyAccess, offset: 0 }));
  assert.deepEqual(read.items, [result]);
  assert.doesNotMatch(JSON.stringify(read), /confirmationToken|challengeId|orderId/);
  assert.deepEqual(f.runtime.ledger.view(), ledger);
  for (const k of ['tradeIntent', 'order', 'paperFill'])
    assert.equal(f.runtime.service.store.list(k).length, 0);
});
test('Hono order study rejects untrusted writes, unknown keys, missing scope, LIVE, stale inputs and invalid study approval paths', async (t) => {
  const f = await fixture(t);
  const request = study();
  assert.equal(
    (await f.write(studies + 'create', request, { 'x-trading-csrf': 'bogus' })).status,
    403,
  );
  assert.equal((await f.write(studies + 'create', { ...request, actor: 'human' })).status, 400);
  assert.equal(
    (await f.write(studies + 'create', { ...request, allowedScopes: ['trade'] })).status,
    403,
  );
  assert.equal(
    (await f.write(studies + 'create', study(combo, { environment: 'LIVE' }))).status,
    400,
  );
  const row = await f.data(await f.write(studies + 'create', request));
  assert.equal(
    (await f.write(studies + 'cancel', { ...studyMutation(row), revision: 2 })).status,
    409,
  );
  assert.equal(
    (await f.write(studies + 'cancel', { ...studyMutation(row), accountId: 'DU2' })).status,
    404,
  );
  assert.equal(
    (
      await f.write('/api/human/order-drafts/' + row.record.id + '/challenge', {
        revision: 1,
        action: 'SUBMIT',
      })
    ).ok,
    false,
  );
  assert.equal(
    (await f.data(await f.write(studies + 'cancel', studyMutation(row)))).record.state,
    'CANCELLED',
  );
  assert.equal((await f.write(studies + 'check', studyEvent(row))).status, 409);
  const remaining = await f.data(
    await f.write(
      studies + 'create',
      study(combo, { expiresAt: new Date(at + 500).toISOString() }, 'soon'),
    ),
  );
  f.advance(501);
  const expiry = await f.data(
    await f.write(studies + 'check', studyEvent(remaining, [quote, optionQuote])),
  );
  assert.equal(expiry.record.state, 'EXPIRED');
  assert.equal(expiry.record.observations, 0);
});

test('Hono binds valid study replies to the requested observation, action and revision', async (t) => {
  let reply;
  const f = await fixture(t, { check: () => reply, cancel: () => reply });
  const row = await f.data(await f.write(studies + 'create', study(combo)));
  const input = studyEvent(row, [optionQuote, quote]);
  const api = createApiPorts(f.runtime).orderStudies;
  const ctx = { actor: 'human', signal: new AbortController().signal };
  const matched = api.check(input, ctx);
  reply = matched;
  assert.deepEqual(await f.data(await f.write(studies + 'check', input)), matched);
  assert.equal((await f.write(studies + 'cancel', studyMutation(row))).status, 502);
  for (const patch of [
    { eventId: 'other' },
    { source: 'other' },
    { authority: 'USER_REPORTED_UNVERIFIED' },
  ]) {
    reply = structuredClone(matched);
    Object.assign(reply.record.last.observation, patch);
    const response = await f.write(studies + 'check', input);
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error.code, 'INVALID_RESPONSE');
  }
  reply = row;
  assert.equal((await f.write(studies + 'check', input)).status, 502);
  reply = matched;
  assert.equal((await f.write(studies + 'check', { ...input, revision: 2 })).status, 502);
  assert.equal(f.runtime.service.store.list('orderStudyObservation').length, 1);
  assert.equal(f.runtime.service.store.list('order').length, 0);
});
