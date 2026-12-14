import test from 'node:test';
import assert from 'node:assert/strict';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { TaskResultSchema } from '../../contracts/src/trading-tasks.ts';
const fields = {
  accountId: 'DU1',
  symbol: 'TEST',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  conid: 1001,
  quantity: 3,
  type: 'LIMIT',
  currency: 'USD',
  limitPrice: '12.34',
  session: 'REGULAR',
  timeInForce: 'DAY',
};
const prior = {
  id: 'history-101',
  revision: 3,
  status: 'ACKNOWLEDGED',
  state: { kind: 'ACKNOWLEDGED' },
  fields,
  brokerOrderId: '101',
  receipt: {
    orderId: '101',
    status: 'Submitted',
    filledQuantity: '0',
    remainingQuantity: '3',
    snapshot: true,
  },
  mode: 'IBKR_PAPER',
};
const partial = {
  ...prior,
  revision: 4,
  state: { kind: 'PARTIALLY_FILLED', filledQuantity: 1, remainingQuantity: 2 },
  receipt: { ...prior.receipt, filledQuantity: '1', remainingQuantity: '2' },
};
const params = { accountId: 'DU1', draftId: prior.id, refreshExisting: true };
const ctx = { allowedScopes: ['trade'] };
function setup({ initial = prior, next = partial, ports = {} } = {}) {
  const calls = [];
  const deny = async () => {
    calls.push('unexpected');
    throw Error('not allowed');
  };
  const api = createTradingTasks({
    now: () => Date.parse('2026-12-12T01:00:00Z'),
    createId: () => 'order-check',
    orders: {
      getIntent: async (id) => {
        calls.push(['get', id]);
        return structuredClone(initial);
      },
      refreshIntent: async (id) => {
        calls.push(['refresh', id]);
        return structuredClone(next);
      },
      upsertIntent: deny,
      prepareIntent: deny,
      searchContracts: deny,
      ...ports,
    },
  });
  return { calls, read: (input = params, context = ctx) => api.draft_order(input, context) };
}
test('status reads report receipt state, fixed source, exact quantities and no draft side effects', async () => {
  const { calls, read } = setup({
    next: { ...partial, approval: { tokenHash: 'private' }, confirmationToken: 'private' },
  });
  const result = await read();
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.activity, 'STATUS');
  assert.equal(result.data.draft.state.kind, 'PARTIALLY_FILLED');
  assert.equal(result.data.draft.receipt.filledQuantity, '1');
  assert.equal(result.data.draft.receipt.remainingQuantity, '2');
  assert.deepEqual(result.sources, [{ label: 'order.refresh', source: 'IBKR_PAPER', asOf: null }]);
  assert.deepEqual(result.effects, []);
  assert.equal(result.submitted, false);
  assert.equal(result.data.submitted, false);
  assert.deepEqual(calls, [
    ['get', prior.id],
    ['refresh', prior.id],
  ]);
  assert.doesNotMatch(JSON.stringify(result), /private|tokenHash|confirmationToken/);
  const legacy = structuredClone(result);
  delete legacy.data.activity;
  assert.ok(TaskResultSchema.safeParse(legacy).success);
  legacy.data.activity = 'SUBMIT';
  assert.equal(TaskResultSchema.safeParse(legacy).success, false);
});
test('no match is a partial lookup with separate last known receipt and no resubmission invitation', async () => {
  const { calls, read } = setup({
    next: { ...prior, reconciliation: 'NOT_FOUND_NOT_PROOF_OF_FAILURE' },
  });
  const result = await read();
  assert.equal(result.status, 'PARTIAL');
  assert.equal(result.data.activity, 'STATUS');
  assert.deepEqual(result.data.draft.receipt, prior.receipt);
  assert.equal(result.data.draft.reconciliation, 'NOT_FOUND_NOT_PROOF_OF_FAILURE');
  assert.equal(result.missing[0].field, 'order.refresh');
  assert.match(result.missing[0].reason, /本次未查到/);
  assert.match(result.nextActions.join(' '), /重复提交/);
  assert.equal(result.sources.length, 0);
  assert.equal(calls.length, 2);
});
test('absence of a selection does not allow a different order or account to be returned', async () => {
  for (const bad of [
    { id: 'other' },
    { fields: { ...fields, accountId: 'DU2' } },
    { fields: {} },
    { fields: null },
    { brokerOrderId: '102' },
    { receipt: { ...partial.receipt, orderId: '102' } },
    { revision: 1 },
  ]) {
    const { calls, read } = setup({ next: { ...partial, ...bad } });
    const result = await read();
    assert.equal(result.status, 'BLOCKED', JSON.stringify(bad));
    assert.equal(result.data, null);
    assert.equal(calls.length, 2);
    assert.deepEqual(result.effects, []);
    assert.doesNotMatch(JSON.stringify(result), /DU2|other/);
  }
});
test('a status request checks explicit revision, account and draft binding before any read from the broker', async () => {
  for (const [input, initial] of [
    [{ ...params, expectedRevision: 1 }, prior],
    [params, { ...prior, fields: { ...fields, accountId: 'DU2' } }],
    [params, { ...prior, fields: {} }],
    [params, { ...prior, id: 'other' }],
  ]) {
    const { calls, read } = setup({ initial });
    const result = await read(input);
    assert.equal(result.status, 'BLOCKED');
    assert.deepEqual(calls, [['get', prior.id]]);
  }
});
test('cancellation, mixed intent, ungranted trade and account change cannot expose a saved receipt', async () => {
  for (const [input, context] of [
    [params, { allowedScopes: [] }],
    [params, { ...ctx, selectedAccountId: 'DU2' }],
    [{ ...params, intent: { quantity: 1 } }, ctx],
    [{ ...params, contractQuery: {} }, ctx],
    [{ ...params, actor: 'human' }, ctx],
  ]) {
    const { read, calls } = setup();
    const result = await read(input, context);
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.data, null);
    assert.deepEqual(calls, []);
  }
  const controller = new AbortController();
  const { read } = setup({
    ports: {
      refreshIntent: async () => {
        controller.abort();
        return partial;
      },
    },
  });
  await assert.rejects(read(params, { ...ctx, signal: controller.signal }));
});
test('lookup requires an original ID but can follow an unknown order to its first assigned broker ID', async () => {
  const original = {
    ...prior,
    status: 'UNKNOWN',
    state: { kind: 'UNKNOWN', action: 'SUBMIT' },
    brokerOrderId: undefined,
    receipt: undefined,
  };
  const { read, calls } = setup({ initial: original });
  const blocked = await read({ refreshExisting: true });
  assert.equal(blocked.status, 'BLOCKED');
  assert.equal(calls.length, 0);
  const result = await read({ draftId: prior.id, refreshExisting: true, expectedRevision: 3 });
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.accountId, 'DU1');
  assert.equal(result.data.draft.brokerOrderId, '101');
});
test('failed query cannot be presented as a successful saved order or leak transport details', async () => {
  for (const refreshIntent of [
    undefined,
    async () => {
      throw Error('secret-broker-detail');
    },
  ]) {
    const { read } = setup({ ports: { refreshIntent } });
    const result = await read();
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.data?.draft ?? null, null);
    assert.equal(result.submitted, false);
    assert.doesNotMatch(JSON.stringify(result), /secret-broker-detail/);
  }
});
test('preparing a new order is distinct from checking an older order and never exposes confirmation secrets', async () => {
  const { accountId, ...intent } = fields;
  const draft = { id: 'candidate', revision: 1, status: 'READY', fields };
  const { read, calls } = setup({
    ports: {
      upsertIntent: () => draft,
      prepareIntent: async () => ({
        ...draft,
        revision: 2,
        status: 'PREVIEWED',
        state: { kind: 'PREVIEWED' },
        approval: { tokenHash: 'never' },
      }),
    },
  });
  const result = await read({ accountId, intent });
  assert.equal(result.data.activity, 'DRAFT');
  assert.equal(result.data.draft.status, 'PREVIEWED');
  assert.deepEqual(calls, []);
  assert.deepEqual(result.effects, ['SAVED_DRAFT']);
  assert.doesNotMatch(JSON.stringify(result), /never|approval/);
});

test('a selected account is never silently added to a model draft with no specified account', async () => {
  const { calls, read } = setup();
  const value = await read(
    { intent: { symbol: 'TEST' } },
    { ...ctx, fromModel: true, selectedAccountId: 'DU1' },
  );
  assert.equal(value.status, 'NEEDS_INPUT');
  assert.equal(value.data.draft, null);
  assert.equal(value.data.accountId, null);
  assert.equal(value.missing[0].field, 'order.accountId');
  assert.deepEqual(calls, []);
  assert.deepEqual(value.effects, []);
});
test('late guards reject authority changes and wrong contract terms even for the same account and order ID', async () => {
  for (const diff of [
    { symbol: 'OTHER' },
    { conid: 1002 },
    { quantity: 1 },
    { side: 'SELL' },
    { currency: 'HKD' },
    { assetClass: 'OPTION' },
  ]) {
    const { read } = setup({ next: { ...partial, fields: { ...fields, ...diff } } });
    const result = await read();
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.data, null);
  }
  let invalid = false;
  const { read } = setup({
    ports: {
      refreshIntent: async () => {
        invalid = true;
        return partial;
      },
    },
  });
  const result = await read(params, {
    ...ctx,
    assertCurrent() {
      if (invalid) throw Error('secret-authority-guard');
    },
  });
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.data, null);
  assert.doesNotMatch(JSON.stringify(result), /secret-authority-guard/);
});
test('nested session and human review handles are rejected before reaching chat task results', async () => {
  for (const k of ['csrfToken', 'challengeId', 'approval', 'tokenHash', 'confirmationToken']) {
    const { read } = setup({
      next: { ...partial, receipt: { ...partial.receipt, custom: { [k]: 'never-visible' } } },
    });
    const result = await read();
    assert.equal(result.status, 'BLOCKED', k);
    assert.equal(result.data, null);
    assert.doesNotMatch(JSON.stringify(result), /never-visible/);
  }
});

const optionFields = {
  ...fields,
  assetClass: 'OPTION',
  right: 'CALL',
  strike: '25.0100',
  expiration: '2027-01-15',
  multiplier: 50,
};
test('a lookup never relabels a different option series, session, price or source as the original order', async () => {
  const initial = { ...prior, fields: optionFields, synthetic: true };
  const matched = { ...partial, fields: optionFields, synthetic: true };
  const result = await setup({ initial, next: matched }).read();
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.sources[0].source, 'SYNTHETIC');
  for (const patch of [
    { synthetic: false },
    { mode: 'LIVE' },
    ...[
      { right: 'PUT' },
      { strike: '25.0101' },
      { expiration: '2027-01-22' },
      { multiplier: 100 },
      { limitPrice: '12.35' },
      { positionEffect: 'CLOSE' },
      { session: 'EXTENDED' },
      { timeInForce: 'GTC' },
    ].map((diff) => ({ fields: { ...optionFields, ...diff } })),
  ]) {
    const r = await setup({ initial, next: { ...matched, ...patch } }).read();
    assert.equal(r.status, 'BLOCKED', JSON.stringify(patch));
    assert.equal(r.data, null);
    assert.deepEqual(r.sources, []);
    assert.deepEqual(r.effects, []);
  }
});
test('mixed stock and option instructions or a revision without a draft ID cannot create a new order', async () => {
  const { accountId, ...intent } = fields;
  const { read, calls } = setup();
  for (const request of [
    { accountId, intent, expectedRevision: 5 },
    { accountId, intent: { ...intent, right: 'PUT', strike: '50' } },
    { accountId, intent: { ...intent, multiplier: 100 } },
    { accountId, intent: { ...intent, limitPrice: '0.0000' } },
  ]) {
    const result = await read(request);
    assert.equal(result.status, 'BLOCKED');
    assert.deepEqual(result.effects, []);
  }
  assert.deepEqual(calls, []);
});
test('frozen previews bind all submitted terms, source and next revision before reporting a saved draft', async () => {
  const { accountId, ...intent } = optionFields;
  const saved = {
    id: 'candidate-9',
    revision: 1,
    fields: optionFields,
    mode: 'IBKR_PAPER',
    synthetic: true,
    status: 'READY',
  };
  const prepared = { ...saved, revision: 2, status: 'PREVIEWED' };
  const verify = async (save, preview) => {
    const { read } = setup({
      ports: { upsertIntent: () => save, prepareIntent: () => preview },
    });
    return read({ accountId, intent });
  };
  assert.equal((await verify(saved, prepared)).status, 'COMPLETE');
  for (const patch of [
    { id: 'unrelated-2' },
    { revision: 1 },
    { revision: 3 },
    { status: 'ACKNOWLEDGED' },
    { receipt: { status: 'Submitted' } },
    { fields: { ...optionFields, accountId: 'DU2' } },
    { fields: { ...optionFields, right: 'PUT' } },
    { fields: { ...optionFields, limitPrice: '12.35' } },
    { synthetic: false },
    { mode: 'LIVE' },
  ]) {
    const result = await verify(saved, { ...prepared, ...patch });
    assert.equal(result.status, 'BLOCKED', JSON.stringify(patch));
    assert.equal(result.data, null);
    assert.deepEqual(result.effects, ['SAVED_DRAFT']);
    assert.equal(result.submitted, false);
    assert.doesNotMatch(JSON.stringify(result), /DU2|unrelated-2/);
  }
  const { read, calls } = setup({
    ports: {
      upsertIntent: ({ fields }) => {
        fields.quantity = 900;
        return { ...saved, fields };
      },
    },
  });
  const result = await read({ accountId, intent });
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.data, null);
  assert.deepEqual(result.effects, ['SAVED_DRAFT']);
  assert.deepEqual(calls, []);
});
