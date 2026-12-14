import test from 'node:test';
import assert from 'node:assert/strict';
import { HumanAccountSelection } from '../../application/src/account-selection.ts';
const signal = new AbortController().signal;
const accounts = async () => ({
  accounts: [{ accountId: 'DU1' }, { accountId: 'DU2' }],
  unavailable: null,
});
const ports = { accounts, signal };

test('account context uses immutable versions, invalidates prior and round-trip bindings, and grants nothing', async () => {
  const service = new HumanAccountSelection();
  const initial = service.binding();
  initial.selection.accountId = 'forged';
  assert.deepEqual(service.read(), { revision: 0, accountId: null });
  await service.select({ revision: 0, accountId: 'DU1' }, ports);
  assert.equal(initial.signal.aborted, true);
  const first = service.binding();
  await service.select({ revision: 1, accountId: 'DU1' }, ports);
  assert.equal(first.signal.aborted, false);
  await service.select({ revision: 1, accountId: 'DU2' }, ports);
  await service.select({ revision: 2, accountId: 'DU1' }, ports);
  assert.throws(() => service.requireCurrent(first.selection, 'DU1'), {
    code: 'ACCOUNT_SELECTION_CHANGED',
  });
  assert.throws(() => service.requireCurrent(service.read(), 'DU2'), {
    code: 'ACCOUNT_SELECTION_MISMATCH',
  });
  assert.deepEqual(Object.keys(service.read()).sort(), ['accountId', 'revision']);
  await service.select(
    { revision: 3, accountId: null },
    {
      signal,
      accounts: () => {
        throw new Error('clearing must not call broker');
      },
    },
  );
  assert.deepEqual(service.read(), { revision: 4, accountId: null });
});

test('selection rejects forged/stale/unknown/duplicate/unavailable input without changing current context', async () => {
  const service = new HumanAccountSelection();
  for (const input of [
    { revision: 0, accountId: 'DU1', actor: 'human' },
    { revision: -1, accountId: null },
    { revision: 0, accountId: '../data' },
  ])
    await assert.rejects(service.select(input, ports), { code: 'INVALID_ACCOUNT_SELECTION' });
  await assert.rejects(service.select({ revision: 1, accountId: 'DU1' }, ports), {
    code: 'ACCOUNT_SELECTION_CHANGED',
  });
  await assert.rejects(service.select({ revision: 0, accountId: 'DU9' }, ports), {
    code: 'ACCOUNT_SELECTION_DENIED',
  });
  for (const result of [
    { accounts: [{ accountId: 'DU1' }, { accountId: 'DU1' }], unavailable: null },
    { accounts: [], unavailable: { code: 'OFFLINE', message: 'not configured' } },
    { accounts: 'invalid' },
  ])
    await assert.rejects(
      service.select({ revision: 0, accountId: 'DU1' }, { signal, accounts: async () => result }),
    );
  assert.deepEqual(service.read(), { revision: 0, accountId: null });
});

test('concurrent account changes compare the original version after the asynchronous catalogue read', async () => {
  const service = new HumanAccountSelection();
  let finish;
  const pending = service.select(
    { revision: 0, accountId: 'DU1' },
    {
      signal,
      accounts: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    },
  );
  await service.select({ revision: 0, accountId: 'DU2' }, ports);
  finish(await accounts());
  await assert.rejects(pending, { code: 'ACCOUNT_SELECTION_CHANGED' });
  assert.deepEqual(service.read(), { revision: 1, accountId: 'DU2' });
  const controller = new AbortController();
  const cancelled = service.select(
    { revision: 1, accountId: 'DU1' },
    {
      signal: controller.signal,
      accounts: async () => {
        controller.abort();
        return accounts();
      },
    },
  );
  await assert.rejects(cancelled);
  assert.equal(service.read().accountId, 'DU2');
});
