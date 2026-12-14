import test from 'node:test';
import assert from 'node:assert/strict';
import { TRADING_TASK_NAMES } from '../../contracts/src/trading-tasks.ts';
import {
  exportTaskReport,
  readTaskReport,
  sameTaskReport,
} from '../../contracts/src/task-report-codec.ts';
import { parseCsv } from '../../domain/src/files.ts';
const formats = ['JSON', 'CSV', 'MARKDOWN'];
const report = (extra = {}) => ({
  task: 'research_market',
  taskId: 'synthetic-report',
  generatedAt: '2026-12-08T00:00:00Z',
  status: 'NEEDS_INPUT',
  sources: [{ label: 'Synthetic source', source: 'TEST_ONLY', asOf: null }],
  missing: [{ field: 'quote', reason: 'No real data configured' }],
  warnings: [],
  nextActions: [],
  effects: [],
  submitted: false,
  data: null,
  ...extra,
});
test('all ten task types round-trip all three formats including missing-data statuses without modifying input', () => {
  for (const task of TRADING_TASK_NAMES)
    for (const format of formats) {
      const original = report({ task });
      const before = structuredClone(original);
      const artifact = exportTaskReport(original, format);
      assert.deepEqual(readTaskReport(artifact.content, format), original);
      assert.equal(sameTaskReport(original, readTaskReport(artifact.content, format)), true);
      assert.deepEqual(original, before);
      assert.match(artifact.name, /^[a-z_]+-synthetic-report\.(json|csv|md)$/);
    }
});
test('quoted commas, newline, formula text and markdown fences stay literal and cannot alter the report structure', () => {
  const original = report({
    warnings: [
      '=HYPERLINK("https://invalid.example")',
      '+cmd',
      '@SUM(A1)',
      '\t=cmd',
      'line1\nline2, "quoted"',
      '```\n<script>alert(1)</script>\n````',
    ],
    nextActions: ['Do not execute file content'],
  });
  for (const format of formats)
    assert.deepEqual(readTaskReport(exportTaskReport(original, format).content, format), original);
  const csv = exportTaskReport(original, 'CSV').content;
  const rows = parseCsv(csv, (_, message) => new Error(message));
  for (const row of rows)
    for (const value of Object.values(row)) assert.doesNotMatch(value, /^[\s]*[=+@]/);
  const md = exportTaskReport(original, 'MARKDOWN').content;
  assert.match(md, /`````json/);
  assert.doesNotMatch(md, /^<script>/m);
});
test('arbitrary precision decimal strings and source times are preserved and a different report is detected', () => {
  const original = report({
    data: {
      question: 'Synthetic',
      securities: [],
      opportunities: null,
      calendar: null,
      documents: [],
      savedReport: null,
      calculation: { exactMinor: '9007199254740993', decimal: '1.0000000000000001', unknown: null },
    },
  });
  for (const format of formats) {
    const artifact = exportTaskReport(original, format);
    const decoded = readTaskReport(artifact.content, format);
    assert.equal(decoded.data.calculation.exactMinor, '9007199254740993');
    assert.equal(
      sameTaskReport(original, { ...decoded, generatedAt: '2026-12-08T00:00:01Z' }),
      false,
    );
  }
});
test('invalid or silently stripped fields, nonfinite numbers, undefined, cycles and excessive depth fail before serialization', () => {
  for (const extra of [
    { submitted: true },
    { unknown: 1 },
    { data: { unknown: 1 } },
    { warnings: [undefined] },
  ])
    assert.throws(() => exportTaskReport(report(extra), 'JSON'));
  const cyclic = {};
  cyclic.self = cyclic;
  for (const value of [NaN, Infinity, -0, 1n, new Date(), cyclic, () => {}])
    assert.throws(() => exportTaskReport(report({ data: value }), 'JSON'));
  let nested = {};
  for (let i = 0; i < 70; i++) nested = { nested };
  assert.throws(() => exportTaskReport(report({ data: nested }), 'JSON'));
  assert.throws(() => exportTaskReport(report({ warnings: ['x'.repeat(1_000_001)] }), 'JSON'));
});
test('executable getters are rejected without running them', () => {
  const original = report();
  let called = false;
  Object.defineProperty(original, 'data', {
    enumerable: true,
    get() {
      called = true;
      throw new Error('must not execute');
    },
  });
  assert.throws(() => exportTaskReport(original, 'JSON'));
  assert.equal(called, false);
});
test('corrupt files, duplicate CSV fields, unknown format and modified markdown boundaries are rejected', () => {
  const original = report();
  for (const [content, format] of [
    ['{}', 'JSON'],
    ['{"submitted":true}', 'JSON'],
    ['bad', 'CSV'],
    ['# other', 'MARKDOWN'],
    ['{}', 'HTML'],
  ])
    assert.throws(() => readTaskReport(content, format));
  const csv = exportTaskReport(original, 'CSV').content;
  assert.throws(() => readTaskReport(csv + '"task","""research_market"""\r\n', 'CSV'));
  const md = exportTaskReport(original, 'MARKDOWN').content;
  assert.throws(() => readTaskReport(md + '<script>bad</script>', 'MARKDOWN'));
  assert.throws(() => readTaskReport(md.slice(0, -5), 'MARKDOWN'));
});
test('filename cannot escape the download target through task identity', () => {
  const artifact = exportTaskReport(report({ taskId: '../unsafe\\report\n' }), 'CSV');
  assert.equal(artifact.name, 'research_market-unsafereport.csv');
});
