import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  loadFeatureContext,
  auditFeatureTraces,
  renderFeatureTraces,
} from './check-feature-traces.mjs';

const base = loadFeatureContext();
const copy = () => ({
  ...base,
  coverage: structuredClone(base.coverage),
  current: structuredClone(base.current),
  rows: structuredClone(base.rows),
});
function rejects(index, edit, reason) {
  const context = copy();
  const item = context.coverage.features[index - 1];
  edit(item, item.trace, context);
  assert.throws(() => auditFeatureTraces(context), reason);
}

test('all seventy original features have separate source observations, UI and service declarations, route contracts and named tests', () => {
  const result = auditFeatureTraces(base);
  assert.equal(result.features, 70);
  assert.deepEqual(result.entries, { 对话: 56, 持仓简报: 11, 收件箱: 3 });
  assert.equal(
    Object.values(result.status).reduce((a, b) => a + b),
    70,
  );
  assert.deepEqual(Object.keys(result.sourceLabels).sort(), ['D', 'E', 'G', 'H', 'T']);
  for (const item of base.coverage.features) {
    assert.ok(item.trace.tests.every((link) => item.validationPaths.includes(link.path)));
    assert.ok(
      item.trace.ui
        .concat(item.trace.services)
        .every((link) => item.implementationPaths.includes(link.path)),
    );
  }
});
test('the human trace index is reproducible with each original acceptance, including untested and Pro items', () => {
  const content = renderFeatureTraces(base);
  assert.equal(readFileSync(new URL('../docs/feature-paths.md', import.meta.url), 'utf8'), content);
  assert.equal(content.match(/^## F\d\d$/gm).length, 70);
  for (const [id, , evidence, , acceptance] of base.rows) {
    const item = content.split('## ' + id + '\n')[1].split('\n## ')[0];
    assert.ok(item.includes(acceptance) && item.includes(evidence));
  }
});
test('entry-only and missing-source findings cannot be promoted to original tests or dropped', () => {
  rejects(
    56,
    (_, t) => {
      t.sourceEvidence = ['T'];
    },
    /F56 source evidence/,
  );
  rejects(
    67,
    (item, t, c) => {
      c.coverage.features.splice(66, 1);
    },
    /expected 70/,
  );
  rejects(
    70,
    (item) => {
      item.id = 'F69';
    },
    /F70 incorrect inventory/,
  );
});
test('changing the status table or a trace never changes the original acceptance or adds a second state source', () => {
  rejects(
    45,
    (item) => {
      item.status = 'VERIFIED';
    },
    /F45 status mismatch/,
  );
  rejects(
    1,
    (item, t, c) => {
      c.current[0][3] = 'UNKNOWN';
    },
    /F01 status mismatch/,
  );
  rejects(
    2,
    (item, t, c) => {
      c.rows[1][4] = 'different requirement';
    },
    /F02 original acceptance/,
  );
  rejects(
    16,
    (item) => {
      item.implementationStateRef = 'agent-requirements.json#F17';
    },
    /F16 status mismatch/,
  );
});
test('a primary entry and cross-workspace paths must remain distinguishable', () => {
  rejects(
    11,
    (item) => {
      item.primaryEntry = '对话';
    },
    /F11 primary entry/,
  );
  rejects(
    31,
    (_, t) => {
      t.entry = '对话 › 无关功能页面';
    },
    /F31 entry does not start/,
  );
  rejects(
    66,
    (_, t) => {
      t.personalScope = ' ';
    },
    /F66 incomplete trace/,
  );
});
test('an existing file, inactive component or unmounted service cannot substitute for an actual declaration', () => {
  rejects(
    15,
    (_, t) => {
      t.ui[0].symbol = 'MissingScreen';
    },
    /F15 unreachable/,
  );
  rejects(
    20,
    (_, t, c) => {
      c.ui = new Map(c.ui);
      c.ui.delete(t.ui[0].path);
    },
    /F20 unreachable/,
  );
  rejects(
    32,
    (_, t, c) => {
      c.services = new Map(c.services);
      c.services.delete(t.services[0].path);
    },
    /F32 unreachable/,
  );
  rejects(
    34,
    (_, t) => {
      t.services = [t.ui[0]];
    },
    /F34 unreachable/,
  );
  rejects(
    45,
    (item) => {
      item.implementationPaths = [];
    },
    /F45 unindexed implementation/,
  );
});
test('unknown HTTP verbs, wrong resources and duplicate endpoint evidence fail the index check', () => {
  rejects(
    25,
    (_, t) => {
      t.interfaces[0] = 'DELETE /api/tasks/research_prediction';
    },
    /F25 unknown method/,
  );
  rejects(
    38,
    (_, t) => {
      t.interfaces[0] = 'PATCH /api/unavailable';
    },
    /F38 unknown method/,
  );
  rejects(
    60,
    (_, t) => {
      t.interfaces.push(t.interfaces[0]);
    },
    /F60 duplicate/,
  );
});
test('removing a named case or replacing it with the path of a report is detected', () => {
  rejects(
    43,
    (_, t) => {
      t.tests[0].test += ' removed';
    },
    /F43 missing named test/,
  );
  rejects(
    68,
    (_, t) => {
      t.tests[0].path = 'docs/feature-paths.md';
    },
    /F68 missing named test/,
  );
  rejects(
    70,
    (item) => {
      item.validationPaths = [];
    },
    /F70 unindexed test/,
  );
});
test('a newly verified item updates the matrix projection only and cannot alter reference product labels', () => {
  const c = copy();
  const row = c.current[69];
  const current = c.requirements.find((x) => x.id === 'F70');
  const status = current.status === 'VERIFIED' ? 'IN_PROGRESS' : 'VERIFIED';
  c.requirements = c.requirements.map((q) => (q.id === current.id ? { ...q, status } : q));
  row[3] = status;
  const before = auditFeatureTraces(base);
  const next = auditFeatureTraces(c);
  assert.deepEqual(next.sourceLabels, before.sourceLabels);
  assert.notDeepEqual(next.status, before.status);
  assert.equal(renderFeatureTraces(c), renderFeatureTraces(base));
});

test('feature paths verify the standalone application transport by its actual named test', () => {
  const path = 'apps/trading-agent/test/local-research.test.js';
  const entry = base.coverage.features
    .find((row) => row.id === 'F43')
    .trace.tests.find((x) => x.path === path);
  assert.ok(entry && entry.test.includes('isolated Pi SSE transport'));
  assert.ok(base.tests.get(path).has(entry.test));
  rejects(
    43,
    (_, trace) => {
      trace.tests.find((x) => x.path === path).test += ' missing';
    },
    /missing named test/,
  );
  rejects(
    43,
    (_, trace) => {
      trace.tests.find((x) => x.path === path).path =
        'apps/trading-agent/../test/local-research.test.js';
    },
    /missing named test/,
  );
});
