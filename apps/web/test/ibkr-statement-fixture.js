// Deliberately fictitious English single-day statements for browser and decoder checks.
export function statementCSV(day = 'first', account = 'DU1') {
  const [date, cash, qty, price, stock, optionPrice, option, gross, total] = {
    first: [
      'November 2, 2026',
      '724.85',
      10,
      '50.00',
      '500.00',
      '0.90',
      '-90',
      '1224.85',
      '1134.85',
    ],
    middle: [
      'November 16, 2026',
      '726.15',
      10,
      '48.00',
      '480.00',
      '1.80',
      '-180',
      '1206.15',
      '1026.15',
    ],
    last: ['December 2, 2026', '775.95', 8, '68.75', '550.00', null, '0', '1325.95', '"1,325.95"'],
  }[day];
  const nav = (asset, long, short, value) =>
    ['Net Asset Value', 'Data', asset, 0, long, short, value, value].join(',');
  const lines = [
    'Statement,Header,Field Name,Field Value',
    'Statement,Data,Title,Activity Statement',
    'Statement,Data,Period,"' + date + '"',
    'Account Information,Header,Field Name,Field Value',
    'Account Information,Data,Name,"PRIVATE, ""TEST"" NAME"',
    'Account Information,Data,Account,' + account,
    'Account Information,Data,Base Currency,USD',
    'Net Asset Value,Header,Asset Class,Prior Total,Current Long,Current Short,Current Total,Change',
    nav('Cash', cash, '0', cash),
    nav('Stock', stock, '0', stock),
    nav('Options', '0', option, option),
    nav('Total', gross, option, total),
    'Open Positions,Header,DataDiscriminator,Asset Category,Currency,Symbol,Quantity,Mult,Cost Price,Cost Basis,Close Price,Value,Unrealized P/L,Code',
    'Open Positions,Data,Summary,Stocks,USD,TEST,' + qty + ',1,0,0,' + price + ',' + stock + ',0,',
  ];
  if (optionPrice)
    lines.push(
      'Open Positions,Data,Summary,Equity and Index Options,USD,TEST 18DEC26 60 C,-1,100,0,0,' +
        optionPrice +
        ',' +
        option +
        ',0,',
    );
  return lines.join('\r\n') + '\r\n';
}
