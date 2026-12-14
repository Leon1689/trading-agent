import test from 'node:test';
import assert from 'node:assert/strict';
import { createMultiBrokerRead } from '../../infrastructure/src/multi-broker-read.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';
import { BrokerChecksSchema, checksMatch } from '../../contracts/src/broker-probe.ts';
import {
  BrokerReadPolicySchema,
  BrokerReadStatusSchema,
} from '../../contracts/src/broker-read-connection.ts';
import { brokerProbe, BrokerProbeFailure } from '../../domain/src/broker-probe.ts';
import { brokerReadView } from '../../domain/src/broker-read-connection.ts';
import { brokerAccountListSchema } from '../../contracts/src/accounts.ts';
import { AccountsSchema } from '../../contracts/src/workbench-views.ts';
import { checksFixture } from './broker-checks-fixture.js';
const at = '2026-12-13T00:00:00.000Z';
const envelope = (source = 'ibkr', ids = ['DU1']) => ({
  source,
  asOf: null,
  mode: 'live',
  receivedAt: at,
  accessMode: 'READ_ONLY',
  data: ids.map((accountId) => ({ accountId })),
  missing: [],
});
const entry = (name, ids) => ({ name, accountIds: ids, read: async () => envelope(name, ids) });
const ibkr = entry('ibkr', ['DU1', 'DU2']);
const moomoo = entry('moomoo', ['MOOMOO-1']);
const router = (...entries) => createMultiBrokerRead(entries, () => assert.fail('no fallback'));
const all = brokerProbe('ibkr', 2, 2);
const missing = brokerProbe('moomoo', 1, 0, 'ACCESS_DENIED');
const policy = {
  id: 'ibkr-read',
  revision: 1,
  enabled: true,
  observation: {
    configurationKey: 'a'.repeat(64),
    source: 'configured_brokers',
    mode: 'live',
    checkedAt: at,
    accountIds: ibkr.accountIds,
    checks: [all, missing],
  },
};
const config = {
  mode: 'live',
  configured: true,
  accountIds: [...ibkr.accountIds, ...moomoo.accountIds],
  configurationKey: policy.observation.configurationKey,
  multiBroker: true,
};

test('broker checks validate empty, partial, complete and failed lists without exposing provider errors', () => {
  for (const count of [0, 1, 2])
    assert.equal(
      brokerProbe('ibkr', 2, count).outcome,
      ['NONE_LISTED', 'SOME_LISTED', 'ALL_LISTED'][count],
    );
  for (const [code, reason] of [
    ['AUTH_REQUIRED', 'AUTHORIZATION'],
    ['UPSTREAM_AUTH', 'AUTHORIZATION'],
    ['ACCOUNT_IDENTITY', 'IDENTITY'],
    ['TOOL_CONTRACT', 'RESPONSE'],
    ['UPSTREAM_SCHEMA', 'RESPONSE'],
    ['private-host-diagnostic', 'READ_FAILED'],
  ]) {
    const result = brokerProbe('webull', 1, 0, code);
    assert.equal(result.reason, reason);
    assert.equal(result.outcome, 'UNAVAILABLE');
    assert(!JSON.stringify(result).includes(code));
  }
});
test('broker probes reject contradictory totals, fake success, duplicate sources, synthetic evidence and extra fields', () => {
  assert(BrokerChecksSchema.safeParse([all, missing]).success);
  for (const rows of [
    [],
    [all, all],
    [{ ...all, configured: 1 }],
    [{ ...all, matched: 0 }],
    [{ ...missing, reason: null }],
    [{ ...missing, matched: 1 }],
    [{ ...all, reason: 'AUTHORIZATION' }],
    [{ ...all, region: 'US' }],
    [{ ...all, configured: 0 }],
    [{ ...all, matched: 1001, configured: 1001 }],
    [{ ...all, broker: 'other' }],
  ]) {
    assert(!BrokerChecksSchema.safeParse(rows).success);
  }
  for (const [total, source, mode] of [
    [2, 'configured_brokers', 'synthetic'],
    [2, 'ibkr', 'live'],
    [3, 'configured_brokers', 'live'],
  ])
    assert(!checksMatch([all, missing], total, source, mode));
  assert(!brokerAccountListSchema.safeParse({ ...envelope(), checks: [all] }).success);
  assert(
    !AccountsSchema.safeParse({ checks: [missing], accounts: [], snapshots: [], unavailable: null })
      .success,
  );
  assert(
    !AccountsSchema.safeParse({
      checks: [all],
      accounts: [],
      snapshots: [],
      unavailable: { code: 'FAILED', message: 'failed' },
    }).success,
  );
});
test('broker probe history is bound to the exact connection and preserves old records without fabricating evidence', () => {
  const parsed = BrokerReadPolicySchema.parse(policy);
  const view = brokerReadView(parsed, config);
  assert(BrokerReadStatusSchema.safeParse(view).success);
  assert.deepEqual(view.lastCheck.checks, [all, missing]);
  assert.equal(
    brokerReadView(parsed, { ...config, configurationKey: 'b'.repeat(64) }).lastCheck,
    null,
  );
  assert.deepEqual(brokerReadView({ ...parsed, enabled: false }, config).lastCheck, view.lastCheck);
  const old = structuredClone(parsed);
  delete old.observation.checks;
  assert(BrokerReadPolicySchema.safeParse(old).success);
  assert.equal(brokerReadView(old, config).lastCheck.checks, undefined);
  for (const patch of [
    { mode: 'synthetic' },
    { source: 'ibkr' },
    { accountIds: ['DU1'] },
    { accountIds: [] },
    { checks: [missing, missing] },
  ]) {
    assert(
      !BrokerReadPolicySchema.safeParse({
        ...parsed,
        observation: { ...parsed.observation, ...patch },
      }).success,
    );
  }
  for (const ids of [
    ['DU1', 'DU2'],
    ['DU1', 'DU3', 'MOOMOO-1'],
  ])
    assert(!BrokerReadStatusSchema.safeParse({ ...view, accountIds: ids }).success);
});
test('broker routing rejects another broker’s account even when it belongs to the combined allowlist', async () => {
  for (const response of [
    envelope('ibkr', ['MOOMOO-1']),
    envelope('moomoo', ['DU1']),
    { ...envelope(), mode: 'synthetic' },
    envelope('ibkr', ['DU2', 'DU2']),
    { ...envelope(), checks: [brokerProbe('ibkr', 2, 1)] },
    { ...envelope(), accessMode: undefined },
  ]) {
    const listing = await router({ ...ibkr, read: async () => response }, moomoo)(
      'broker.accounts',
      {},
    );
    assert.deepEqual(
      listing.data.map((row) => row.accountId),
      ['MOOMOO-1'],
    );
    assert.equal(listing.checks[0].outcome, 'UNAVAILABLE');
    assert.equal(listing.checks[0].reason, 'IDENTITY');
    assert(listing.missing.includes('ibkr:account_list_unavailable'));
  }
  await assert.rejects(
    router({ ...ibkr, read: async () => envelope('moomoo') }, moomoo)('broker.snapshot', {
      accountId: 'DU1',
    }),
    { code: 'ACCOUNT_IDENTITY' },
  );
  assert.throws(() => router(ibkr, entry('ibkr', ['DU3'])), { code: 'INVALID_CONFIG' });
});
test('broker partial failures retain valid listings and distinguish no match from read failure', async () => {
  const f = checksFixture();
  const value = await f.provider.request('broker.accounts');
  assert.equal(value.data.length, 2);
  assert.deepEqual(
    value.checks.find((r) => r.broker === 'moomoo'),
    brokerProbe('moomoo', 1, 0),
  );
  assert.deepEqual(
    value.checks.find((r) => r.broker === 'ibkr'),
    brokerProbe('ibkr', 2, 1),
  );
  assert.deepEqual(
    value.checks.find((r) => r.broker === 'webull'),
    brokerProbe('webull', 1, 1),
  );
  assert.deepEqual(
    value.checks.find((r) => r.broker === 'rockflow'),
    brokerProbe('rockflow', 1, 0, 'ACCOUNT_IDENTITY'),
  );
});
test('broker listing never silently turns mass failure or cancellation into a successful empty result', async () => {
  const fail = (name, code) => ({
    ...entry(name, [name]),
    read: async () => {
      throw new ProviderError(code, 'PRIVATE metadata', 502);
    },
  });
  await assert.rejects(
    router(fail('ibkr', 'ACCESS_DENIED'), fail('moomoo', 'TOOL_CONTRACT'))('broker.accounts', {}),
    (error) => {
      assert(error instanceof BrokerProbeFailure);
      assert.equal(error.checks.length, 2);
      assert(!JSON.stringify(error).includes('PRIVATE'));
      return true;
    },
  );
  for (const code of ['TIMEOUT', 'ABORTED']) {
    await assert.rejects(router(ibkr, fail('moomoo', code))('broker.accounts', {}), { code });
  }
  await assert.rejects(router(ibkr, moomoo)('broker.accounts', {}, AbortSignal.abort()), {
    code: 'ABORTED',
  });
});
