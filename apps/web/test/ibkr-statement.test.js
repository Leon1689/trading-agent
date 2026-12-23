import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePaperStatement, readPaperStatements } from '../src/features/chat/ibkr-statement.ts';
import { statementCSV } from './ibkr-statement-fixture.js';
const report = statementCSV();
const parse = (x) => parsePaperStatement(x, 'DU1');
const file = (s) => new File([s], 'private-file.csv');
test('IBKR desktop decodes only the selected day, exact USD amounts and individual stock and standard option marks', () => {
  const sample = parse('\ufeff' + report);
  assert.deepEqual(sample, {
    date: '2026-11-02',
    cashCents: 72485,
    valueCents: 113485,
    positions: [
      { asset: 'STK', symbol: 'TEST', quantityE8: '1000000000', marketValueCents: 50000 },
      {
        asset: 'OPT',
        symbol: 'TEST261218C00060000',
        quantityE8: '-100000000',
        marketValueCents: -9000,
      },
    ],
  });
  assert.deepEqual(
    parse(
      report.replace('TEST 18DEC26 60 C', 'TEST  261218C00060000').replace('724.85', '724.8500000'),
    ),
    sample,
  );
  assert.equal(parse(statementCSV('last')).valueCents, 132595);
  assert.equal(parse(report.split('Open Positions')[0]).positions, null);
  assert.doesNotMatch(JSON.stringify(sample), /NAME|PRIVATE|DU1/);
});
test('IBKR malformed, aggregate, unsupported and ambiguous daily statements do not silently match', () => {
  for (const [from, to] of [
    ['DU1', 'DU2'],
    ['DU1', 'U1'],
    ['Base Currency,USD', 'Base Currency,EUR'],
    ['Activity Statement', 'Portfolio'],
    ['November 2, 2026', 'November 2, 2026 - November 4, 2026'],
    ['November 2, 2026', 'February 30, 2026'],
    ['Current Total', 'Prior Total'],
    ['Current Total', 'Unsupported'],
    ['724.85', '724.851'],
    ['724.85', '7.2485e2'],
    ['724.85', '725.85'],
    ['Current Short', 'Missing Short'],
    ['50.00,500.00', '999.99,500.00'],
    ['0.90,-90', '0.09,-90'],
    ['0.90,-90', '-0.90,-90'],
    ['1224.85,-90', '1234.85,-100'],
    ['500.00,0,500.00', '501.00,-1,500.00'],
    ['724.85,0,724.85', '2500000,0,724.85'],
    ['724.85', '1'.repeat(44)],
    ['724.85', '=724.85'],
    ['724.85', '724.8500000001'],
    ['Summary', 'Lot'],
    ['Stocks,USD', 'Futures,USD'],
    ['Stocks,USD', 'Stocks,CAD'],
    ['TEST 18DEC26', 'TEST 31FEB26'],
    ['TEST 18DEC26 60 C', 'TEST'],
    ['TEST 18DEC26 60 C', 'TEST 18DEC26 60.0001 P'],
    ['-1,100', '-1,10'],
    ['-1,100', '-1.1,100'],
    ['TEST,10,', 'TEST,0,'],
    ['TEST,10,', 'TEST,1.000000001,'],
    ['-90,0,\r\n', '-89,0,\r\n'],
    ['"PRIVATE', 'PRIVATE'],
    ['"PRIVATE', '"foo"bar'],
    ['TEST,10', '==,10'],
  ])
    assert.throws(
      () => parse(report.replace(from, to)),
      { message: 'INVALID_PAPER_STATEMENT' },
      from + ' ' + to,
    );
  for (const bad of [
    report + report,
    report + 'Account Information,Data,Account,DU1',
    report + 'Open Positions,Data,Summary,Stocks,USD,TEST,1,1,0,0,0,0,0,',
    report + 'Statement,Data,Name,"bad',
    report + '\0',
  ])
    assert.throws(() => parse(bad), { message: 'INVALID_PAPER_STATEMENT' });
});
test('desktop file processing is explicitly bounded, rejects duplicate days and discards canceled reads', async () => {
  const read = (files, signal = new AbortController().signal) =>
    readPaperStatements(files, 'DU1', signal);
  assert.deepEqual(
    (await read([file(statementCSV('last')), file(report)])).map((day) => day.date),
    ['2026-11-02', '2026-12-02'],
  );
  for (const group of [
    [],
    Array(367).fill(file(report)),
    [file(report), file(report)],
    [file('private name')],
    [{ size: 2097153 }],
    [new File([new Uint8Array([255])], 'secret.csv')],
  ])
    await assert.rejects(read(group), /INVALID_PAPER_STATEMENT/);
  await assert.rejects(read([file(report)], AbortSignal.abort()), { name: 'AbortError' });
});

test('a secondary NAV performance section is ignored, never used as the strategy return', () => {
  const summary = 'Net Asset Value,Header,Time Weighted Rate of Return\r\n';
  const value = 'Net Asset Value,Data,-3.45%\r\n';
  const withExtra = (extra) =>
    report.replace('Open Positions,Header', extra + 'Open Positions,Header');
  assert.deepEqual(parse(withExtra(summary + value)), parse(report));
  for (const invalid of [
    summary + value + summary + value,
    summary + value + value,
    summary + value + 'Net Asset Value,Data,Cash,0,0,0,0,0\r\n',
    summary + value + 'Net Asset Value,Header,Asset Class,Current Total\r\n',
    summary + 'Net Asset Value,Data,Total\r\n',
    summary,
  ])
    assert.throws(() => parse(withExtra(invalid)), /INVALID_PAPER_STATEMENT/);
  assert.throws(() => parse(summary + value + report), /INVALID_PAPER_STATEMENT/);
});

test('discard the file when the panel is closed during a read', async () => {
  const controller = new AbortController();
  const delayed = {
    size: 42,
    async arrayBuffer() {
      controller.abort();
      return file(report).arrayBuffer();
    },
  };
  await assert.rejects(readPaperStatements([delayed], 'DU1', controller.signal), {
    name: 'AbortError',
  });
});

test('daily statements preserve explicit signed net deposits without inferring zero or mixing transfers', () => {
  const heading = 'Change in NAV,Header,Field Name,Field Value\n';
  const row = 'Change in NAV,Data,Deposits & Withdrawals,';
  for (const [raw, cents] of [
    ['0', 0],
    ['-0.01', -1],
    ['"1,000.50"', 100050],
  ]) {
    assert.equal(parse(report + heading + row + raw).netDepositsCents, cents);
  }
  assert.equal(parse(report).netDepositsCents, undefined);
  assert.equal(
    parse(report + heading + row.replace(' & ', '/') + '-12.50').netDepositsCents,
    -1250,
  );
  for (const bad of [
    row + '3.001',
    row + '2\n' + row + '2',
    'Change in NAV,Data,Position Transfers,1',
  ])
    assert.throws(() => parse(report + heading + bad));
});
