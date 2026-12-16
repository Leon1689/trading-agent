import assert from 'node:assert/strict';
import test from 'node:test';
import { integrationCapabilities } from '../../application/src/integration-capabilities.ts';
import { IntegrationCapabilitiesSchema } from '../../contracts/src/integration-capabilities.ts';
const config = {
  sourceMode: 'live',
  fmp: false,
  alpaca: false,
  ibkrRead: false,
  prediction: false,
  syntheticOperations: [],
  executionMode: 'READ_ONLY',
  paperConfigured: false,
};
test('adapter capability inventory separates eleven read sources and the independently disabled PAPER gateway', () => {
  const rows = integrationCapabilities(config);
  assert.equal(rows.length, 12);
  assert.deepEqual(rows.find((r) => r.id === 'alphavantage').operations, ['market.alphaOptions']);
  const demo = integrationCapabilities({ ...config, alphavantage: 'DEMO' }).find(
    (r) => r.id === 'alphavantage',
  );
  assert(demo.configured && !demo.connectionVerified && !demo.liveAllowed);
  assert.deepEqual(rows.find((r) => r.id === 'taifex').operations, ['market.taifexOptions']);
  assert.deepEqual(rows.find((v) => v.id === 'twse').operations, [
    'market.twseStocks',
    'market.twseIndex',
  ]);
  assert.deepEqual(rows.find((v) => v.id === 'treasury').operations, ['market.parCurve']);
  assert.deepEqual(rows.find((r) => r.id === 'sec').operations, [
    'market.filings',
    'market.disclosures',
    'market.companyBrief',
  ]);
  assert.deepEqual(rows.find((r) => r.id === 'federalreserve').operations, ['market.policy']);
  assert.equal(
    integrationCapabilities({ ...config, sec: true }).find((r) => r.id === 'sec').configured,
    true,
  );
  assert.equal(new Set(rows.map((row) => row.id)).size, 12);
  assert(rows.every((row) => !row.configured && !row.connectionVerified && !row.liveAllowed));
  assert(
    rows
      .filter((row) => row.id !== 'ibkr-paper')
      .every(
        (row) =>
          row.access === 'READ_ONLY' && row.operations.every((name) => !name.startsWith('paper.')),
      ),
  );
  assert(rows.find((row) => row.id === 'fmp').operations.includes('market.news'));
});
test('PAPER configuration describes only implemented actions and never presents unsupported modification, FX or complex orders as executable', () => {
  const row = integrationCapabilities({
    ...config,
    executionMode: 'IBKR_PAPER',
    paperConfigured: true,
  }).find((row) => row.id === 'ibkr-paper');
  assert.equal(row.configured, true);
  assert.equal(row.access, 'PAPER_HUMAN_CONFIRM');
  assert.equal(row.connectionVerified, false);
  assert.deepEqual(row.unavailable, [
    'paper.modify',
    'paper.fx',
    'paper.funds',
    'paper.conditional',
    'paper.oco',
    'paper.multileg',
  ]);
  assert(row.unavailable.every((name) => !row.operations.includes(name)));
  assert.match(row.constraints.join(' '), /人工确认/);
  assert.equal(
    integrationCapabilities({ ...config, executionMode: 'LOCAL_PAPER', paperConfigured: true }).at(
      -1,
    ).configured,
    false,
  );
});
test('synthetic inventory includes only configured fixture operations and cannot claim external connectivity', () => {
  const rows = integrationCapabilities({
    ...config,
    sourceMode: 'synthetic',
    syntheticOperations: ['market.news', 'predict.detail'],
  });
  assert.deepEqual(rows[0].operations, ['market.news']);
  assert(rows[0].unavailable.includes('market.quote'));
  assert.equal(rows[1].configured, false);
  assert.equal(rows[2].configured, false);
  assert(rows.slice(0, 9).every((row) => row.mode === 'SYNTHETIC' && !row.connectionVerified));
});
test('strict reports reject unsupported settings and verified or LIVE claims, and returned arrays do not mutate subsequent reports', () => {
  assert.throws(() => integrationCapabilities({ ...config, executionMode: 'LIVE' }));
  assert.throws(() => integrationCapabilities({ ...config, apiKey: 'secret' }));
  const report = integrationCapabilities(config);
  report[0].connectionVerified = true;
  assert.equal(IntegrationCapabilitiesSchema.safeParse(report).success, false);
  const crossed = integrationCapabilities(config);
  crossed[0].operations.push('paper.submit');
  assert.equal(IntegrationCapabilitiesSchema.safeParse(crossed).success, false);
  const duplicated = integrationCapabilities(config);
  duplicated[1] = duplicated[0];
  assert.equal(IntegrationCapabilitiesSchema.safeParse(duplicated).success, false);
  const conflicting = integrationCapabilities(config);
  conflicting[0].unavailable.push(conflicting[0].operations[0]);
  assert.equal(IntegrationCapabilitiesSchema.safeParse(conflicting).success, false);
  report[1].operations.length = 0;
  assert.equal(integrationCapabilities(config)[1].operations[0], 'market.options');
});

test('separate deployment settings identify configured optional paper operations without claiming a verified connection', () => {
  const optional = {
    ...config,
    executionMode: 'IBKR_PAPER',
    paperConfigured: true,
    paperAmendments: true,
    paperConversions: true,
    ibkrRead: true,
  };
  const row = integrationCapabilities(optional).at(-1);
  for (const op of ['paper.fx', 'paper.modify']) {
    assert(row.operations.includes(op));
    assert(!row.unavailable.includes(op));
    assert(
      !integrationCapabilities({ ...optional, executionMode: 'READ_ONLY' })
        .at(-1)
        .operations.includes(op),
    );
  }
  for (const override of [
    { sourceMode: 'synthetic' },
    { ibkrRead: false },
    { paperConversions: false },
  ])
    assert(
      !integrationCapabilities({ ...optional, ...override })
        .at(-1)
        .operations.includes('paper.fx'),
    );
  assert(!row.connectionVerified && !row.liveAllowed);
});
