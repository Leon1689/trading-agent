import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartNumber, chartSegments, selectChartRows, chartCsv } from '../src/shared/chart-data.ts';

test('unknown provider values stay gaps; chart segments do not connect through missing observations', () => {
  for (const value of [null, undefined, '', ' ', 'oops', false, {}, Infinity, '0x12'])
    assert.equal(chartNumber(value), null);
  assert.equal(chartNumber('0'), 0);
  assert.equal(chartNumber('-1.25'), -1.25);
  const rows = [10, null, 20].map((value, index) => ({ x: String(index), values: { value } }));
  const graph = chartSegments(rows, 'value');
  assert.equal(graph.observations, 2);
  assert.equal(graph.paths.length, 2);
  assert.ok(graph.paths.every((path) => !path.includes(' L')));
  assert.equal(graph.min, 10);
  const extremes = chartSegments(
    [
      { x: '1', values: { v: -1e308 } },
      { x: '2', values: { v: 1e308 } },
    ],
    'v',
  );
  assert.ok(extremes.paths.every((path) => !/NaN|Infinity/.test(path)));
});

test('date zoom, complete CSV and paged table share selection; downloads keep unknown blank and neutralize text formulas', () => {
  const rows = [
    { x: '2026-01-01', values: { p: 12 } },
    { x: '2026-01-02', values: { p: null } },
    { x: '2026-01-03', values: { p: 0 } },
  ];
  const selected = selectChartRows(rows, '2026-01-02', '2026-01-03');
  assert.equal(selected.length, 2);
  const csv = chartCsv(selected, [{ key: 'p', label: '价格', unit: 'USD' }]);
  assert.match(csv, /"2026-01-02",\r\n"2026-01-03",0$/);
  assert.doesNotMatch(csv, /2026-01-01|undefined|null/);
  assert.match(
    chartCsv([{ x: '=CMD()', values: { p: -1 } }], [{ key: 'p', label: '价格', unit: 'USD' }]),
    /"'=CMD\(\)",-1/,
  );
  assert.deepEqual(selectChartRows(rows, '2026-01-03', '2026-01-01'), []);
});
