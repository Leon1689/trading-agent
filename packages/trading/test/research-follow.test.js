import test from 'node:test';
import assert from 'node:assert/strict';
import { createResearchFollow } from '../../application/src/research-follow.ts';
const ref = { kind: 'STRATEGY', id: 'synthetic-draft', version: 1 };
function fixture(row) {
  let reads = 0;
  const app = createResearchFollow({
    readSource: () => {
      reads++;
      return row;
    },
    now: () => Date.parse('2026-12-08T00:00:00Z'),
    hash: () => 'a'.repeat(64),
    repository: new Proxy({}, { get: () => () => assert.fail('No persistence during sharing') }),
    paperAccountAllowed: () => false,
    createDraft: () => assert.fail('No drafting during sharing'),
  });
  return { app, readCount: () => reads };
}
const partial = {
  version: 1,
  requiredScopes: ['portfolio'],
  archived: false,
  ready: false,
  weights: null,
  currency: null,
  rule: { symbol: 'AAA' },
};
test('partial rule sharing retains only known structural fields, declares incompleteness and cannot imply holdings', () => {
  // The partial record deliberately lacks money and scheduling.
  const f = fixture({
    ...partial,
    rule: { symbol: 'AAA', direction: 'LONG', actor: 'Private note', positionNotional: 12345 },
  });
  const out = f.app.share({ source: ref, allowedScopes: ['portfolio'] }, { authority: 'HUMAN_UI' });
  assert.equal(out.document.rule.symbol, 'AAA');
  assert.equal(out.document.rule.direction, 'LONG');
  assert.equal(out.document.rule.schedule, undefined);
  assert.equal(out.document.executable, false);
  assert.ok(out.document.limitations.some((s) => s.includes('尚未完整接受')));
  assert.doesNotMatch(JSON.stringify(out), /Private note|12345/);
  const empty = fixture({ ...partial, rule: null });
  assert.throws(
    () => empty.app.share({ source: ref, allowedScopes: ['portfolio'] }, { authority: 'HUMAN_UI' }),
    { code: 'NO_SHAREABLE_PARAMETERS' },
  );
});
test('aborted requests and model authority cannot read a private source even through the application port', () => {
  const f = fixture(partial);
  const input = { source: ref, allowedScopes: ['portfolio'] };
  const controller = new AbortController();
  controller.abort();
  assert.throws(() => f.app.share(input, { authority: 'HUMAN_UI', signal: controller.signal }), {
    name: 'AbortError',
  });
  assert.throws(() => f.app.share(input, { authority: 'MODEL' }), { code: 'HUMAN_REQUIRED' });
  assert.equal(f.readCount(), 0);
});
