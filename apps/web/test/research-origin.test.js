import test from 'node:test';
import assert from 'node:assert/strict';
import {
  researchReferences,
  buildResearchStrategyInput,
} from '../src/features/chat/research/research-origin.ts';
import { ResearchOriginSchema } from '../../../packages/contracts/src/research-origin.ts';
import { createTradingTasks } from '../../../packages/application/src/trading-tasks.ts';

const stamp = '2026-12-06T00:00:00Z';
const result = (task, data) => ({
  task,
  taskId: 'source-task',
  generatedAt: stamp,
  status: 'COMPLETE',
  data,
  sources: [],
  missing: [],
  warnings: [],
  nextActions: [],
  effects: [],
  submitted: false,
});
const news = result('research_market', {
  question: 'Research the policy impact',
  securities: [
    {
      symbol: 'TEST',
      news: {
        source: 'fixture',
        asOf: null,
        receivedAt: stamp,
        data: [
          {
            id: 'n1',
            title: '<script>source title</script>',
            url: 'https://source.invalid/story',
            publishedAt: '2026-12-05',
            description: 'Wait for a published rule.',
          },
        ],
      },
    },
  ],
});
const reference = researchReferences(news)[0];
function form(values = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    intent: 'Study a policy event',
    hypothesis: 'It may affect demand',
    activationCondition: 'Verify publication and scope before considering a signal',
    ...values,
  }))
    data.set(key, String(value));
  return data;
}

test('research references preserve source identity, conditions and unknown timestamps without inventing external verification', () => {
  const rows = researchReferences(news);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].kind, 'NEWS');
  assert.equal(rows[0].asOf, null);
  assert.equal(rows[0].publishedAt, '2026-12-05');
  assert.equal(rows[0].receivedAt, stamp);
  assert.equal(rows[0].sourceConditions, 'Wait for a published rule.');
  assert.equal(rows[0].verification, 'REFERENCE_UNVERIFIED');
  assert.equal(rows[1].kind, 'MARKET_VIEW');
  assert.equal(rows[1].provider, null);
  assert.equal(rows[1].url, null);
  assert.equal(rows[1].asOf, null);
  assert.deepEqual(researchReferences(result('design_strategy', {})), []);
});

test('prediction platforms and same-name markets stay separate; unsafe links cannot become navigation', () => {
  const rows = researchReferences(
    result('research_prediction', {
      markets: ['kalshi', 'polymarket'].map((platform) => ({
        platform,
        result: {
          source: platform,
          receivedAt: stamp,
          data: [
            {
              id: 'same',
              title: 'Same title',
              rules: 'Exact settlement terms',
              url:
                platform === 'kalshi'
                  ? 'javascript:alert(1)'
                  : 'https://user:secret@source.invalid/event',
            },
          ],
        },
      })),
      events: [
        {
          platform: 'kalshi',
          id: 'detail',
          detail: {
            source: 'kalshi',
            asOf: stamp,
            data: {
              title: 'Detailed event',
              rules: 'A distinct resolution criterion',
              url: 'https://source.invalid/detail',
            },
          },
        },
      ],
    }),
  );
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.slice(0, 2).map((row) => row.provider),
    ['kalshi', 'polymarket'],
  );
  assert.equal(rows[0].url, null);
  assert.equal(rows[1].url, null);
  assert.equal(rows[2].sourceId, 'detail');
  assert.equal(rows[2].sourceConditions, 'A distinct resolution criterion');
});

test('event strategy input adds explicit hypotheses, no money/time defaults and no acceptance of source text as rules', () => {
  const input = buildResearchStrategyInput(reference, form(), false);
  assert.equal(input.previewOnly, true);
  assert.equal(input.answers.budget, undefined);
  assert.equal(input.answers.currency, undefined);
  assert.equal(input.answers.timezone, undefined);
  assert.equal(input.answers.rulePlan, undefined);
  assert.equal(input.answers.entryRule, undefined);
  assert.equal(input.parameterSources.researchOrigin, 'PROPOSED');
  assert.deepEqual(input.answers.researchOrigin.reference, reference);
  const explicit = buildResearchStrategyInput(
    reference,
    form({
      budget: 1234,
      currency: 'USD',
      timezone: 'Asia/Shanghai',
      schedule: 'Research at 16:00; no execution',
      riskTolerance: 'MODERATE',
      weights: 'TEST 1',
    }),
    true,
  );
  assert.equal(explicit.previewOnly, false);
  assert.equal(explicit.answers.budget, 1234);
  assert.equal(explicit.answers.timezone, 'Asia/Shanghai');
  assert.equal(explicit.parameterSources.budget, 'USER');
  assert.throws(() => buildResearchStrategyInput(reference, form({ hypothesis: ' ' }), false));
  for (const patch of [
    { actor: 'human' },
    { reference: { ...reference, verification: 'VERIFIED' } },
    { reference: { ...reference, url: 'file:///private/approval' } },
  ])
    assert.equal(
      ResearchOriginSchema.safeParse({ ...input.answers.researchOrigin, ...patch }).success,
      false,
    );
});

test('strategy clarification requires budget, risk and timing, does not compile reference conditions or save previews', async () => {
  let writes = 0;
  const tasks = createTradingTasks({
    now: () => Date.parse(stamp),
    createId: () => 'clarification-fixture',
    strategies: {
      saveVersion: async () => {
        writes++;
        throw Error('Unexpected save');
      },
    },
  });
  const input = buildResearchStrategyInput(reference, form(), false);
  const preview = await tasks.design_strategy(input, { allowedScopes: ['portfolio'] });
  assert.equal(preview.status, 'NEEDS_INPUT');
  assert.equal(preview.data.strategy.running, false);
  assert.equal(preview.data.strategy.persisted, false);
  assert.deepEqual(preview.effects, []);
  const fields = preview.data.questions.map((item) => item.field);
  for (const required of [
    'budget',
    'currency',
    'riskTolerance',
    'timezone',
    'schedule',
    'rulePlan',
  ])
    assert.ok(fields.includes(required), required);
  assert.equal(preview.data.strategy.fields.compiledRule, undefined);
  assert.ok(preview.warnings.some((warning) => warning.includes('尚未独立核验')));
  assert.equal(writes, 0);
  const denied = await tasks.design_strategy(
    { ...input, previewOnly: false },
    { allowedScopes: ['compute'] },
  );
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(writes, 0);
  const invalidZone = await tasks.design_strategy(
    { ...input, answers: { ...input.answers, timezone: 'Not/AZone' } },
    { allowedScopes: ['portfolio'] },
  );
  assert.ok(invalidZone.data.violations.includes('INVALID_STRATEGY_TIMEZONE'));
});
