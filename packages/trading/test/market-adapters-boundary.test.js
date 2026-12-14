import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProviders, ProviderError } from '../providers.js';

const limits = { minIntervalMs: 0, timeoutMs: 1000, maxBytes: 100000, maxItems: 20, maxPages: 2 };
const invalidConfig = (error) => error instanceof ProviderError && error.code === 'INVALID_CONFIG';

test('provider configuration rejects unexpected authority fields and unsafe fixtures without echoing settings', () => {
  const cycle = {};
  cycle.value = cycle;
  for (const config of [
    { fmp: { apiKeyEnv: 'TEST_KEY', baseUrl: 'https://example.invalid/private' } },
    { limits: { maxItems: NaN } },
    { alpaca: { keyEnv: 'KEY', secretEnv: 'SECRET', feed: 'unknown' } },
    { ibkr: { baseUrl: 'https://localhost:5000/v1/api', accountIds: [] } },
    { mode: 'synthetic', fixtures: { bad: Infinity } },
    { mode: 'synthetic', fixtures: cycle },
    { mode: 'synthetic', fixtures: { bad: () => 'not JSON' } },
  ]) {
    assert.throws(
      () => createProviders(config),
      (error) => {
        assert.ok(invalidConfig(error));
        assert.ok(!error.message.includes('private'));
        return true;
      },
    );
  }
});

test('provider deployment configuration is detached from later mutation and fixture responses remain independent', async () => {
  const config = {
    mode: 'synthetic',
    fixtures: { 'market.quote': [{ symbol: 'TEST', price: '100' }] },
  };
  const provider = createProviders(config, {
    fetchImpl: () => assert.fail('Synthetic data must not fetch'),
  });
  config.fixtures['market.quote'][0].price = '999';
  const first = await provider.request('market.quote', { symbol: 'TEST' });
  assert.equal(first.data[0].price, '100');
  first.data[0].price = '888';
  const second = await provider.request('market.quote', { symbol: 'TEST' });
  assert.equal(second.data[0].price, '100');
  assert.equal(second.mode, 'synthetic');
  assert.deepEqual(second.missing, ['not_market_or_account_evidence']);
});

test('typed quote boundary rejects malformed fields and preserves unknown currency and unavailable numeric data', async () => {
  const config = { fmp: { apiKeyEnv: 'TEST_KEY' }, limits };
  for (const row of [{ symbol: {} }, { currency: ['USD'] }, { price: { amount: 100 } }]) {
    const provider = createProviders(config, {
      env: { TEST_KEY: 'fixture' },
      fetchImpl: async () => Response.json([row]),
    });
    await assert.rejects(provider.request('market.quote', { symbol: 'TEST' }), {
      code: 'UPSTREAM_SCHEMA',
    });
  }
  const provider = createProviders(config, {
    env: { TEST_KEY: 'fixture' },
    fetchImpl: async () => Response.json([{ symbol: 'TEST', price: ' ', volume: null }]),
  });
  const result = await provider.request('market.quote', { symbol: 'TEST' });
  assert.equal(result.data[0].price, null);
  assert.equal(result.data[0].currency, null);
  assert.equal(result.data[0].volume, null);
  assert.equal(result.asOf, null);
});

test('option chain validates nested quotes/Greeks/cursors and exposes source units as unverified', async () => {
  const config = { alpaca: { keyEnv: 'KEY', secretEnv: 'SECRET', feed: 'indicative' }, limits };
  const contract = 'TEST261218C00100000';
  for (const raw of [
    { snapshots: { [contract]: { greeks: [] } } },
    { snapshots: { [contract]: { latestQuote: { bp: {} } } } },
    { snapshots: {}, next_page_token: {} },
  ]) {
    const provider = createProviders(config, {
      env: { KEY: 'fixture-key', SECRET: 'fixture-secret' },
      fetchImpl: async () => Response.json(raw),
    });
    await assert.rejects(provider.request('market.options', { symbol: 'TEST' }), {
      code: 'UPSTREAM_SCHEMA',
    });
  }
  const provider = createProviders(config, {
    env: { KEY: 'fixture-key', SECRET: 'fixture-secret' },
    fetchImpl: async () =>
      Response.json({
        snapshots: {
          [contract]: {
            latestQuote: { bp: 2, ap: 2.5, t: '2026-12-06T00:00:00Z' },
            impliedVolatility: 0.25,
            greeks: { delta: 0.5 },
            secret: 'fixture-secret',
          },
        },
        next_page_token: 'next',
      }),
  });
  const result = await provider.request('market.options', { symbol: 'TEST' });
  assert.equal(result.data[0].greeks.delta, '0.5');
  assert.equal(result.data[0].greeks.gamma, null);
  assert.equal(result.data[0].greekUnits, 'provider_native_units_unverified');
  assert.equal(result.data[0].multiplier, null);
  assert.equal(result.complete, false);
  assert.equal(result.nextCursor, 'next');
  assert.ok(!JSON.stringify(result).includes('fixture-secret'));
});
