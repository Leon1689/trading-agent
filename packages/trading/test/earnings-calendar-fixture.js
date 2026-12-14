export const asOf = '2026-10-28T12:00:00Z';
export const calendar = {
  from: '2026-11-01',
  to: '2026-11-30',
  symbols: ['AAA'],
  timeZone: 'Asia/Shanghai',
  page: 0,
  limit: 100,
};
export function rows(version = 1) {
  return [
    {
      symbol: 'AAA',
      date: version === 1 ? '2026-11-05' : '2026-11-06',
      eventId: 'report-a',
      reportTime: version === 1 ? '16:30' : '16:35',
      timeZone: 'America/New_York',
      isConfirmed: version !== 1,
      reportPeriod: '2026 Q3',
      currency: 'USD',
      epsEstimated: version === 1 ? '1.2080' : '1.3070',
      lastUpdated: version === 1 ? '2026-10-27' : '2026-10-28',
    },
    {
      symbol: 'BBB',
      date: '2026-11-01',
      time: '01:30',
      timeZone: 'America/New_York',
      currency: 'CAD',
    },
    { symbol: 'CCC', date: '2026-11-05', time: 'bmo' },
    { symbol: 'DDD', date: '2026-11-05', releaseAt: '2026-11-05T05:30:00+05:30', confirmed: true },
    { symbol: 'EEE', date: '2026-11-06', time: '17:15', isConfirmed: false },
  ];
}
export function declaration(data = rows().slice(0, 1)) {
  return {
    version: 1,
    source: 'SYNTHETIC_F10',
    sourceUrl: 'https://example.com/earnings',
    asOf,
    coverage: {
      from: calendar.from,
      to: calendar.to,
      symbols: ['AAA', 'BBB'],
      dateBasis: 'SOURCE_DATE',
      complete: true,
      recordCount: data.length,
      nextPage: null,
    },
    rows: data,
  };
}
export function file(data = declaration()) {
  return {
    id: 'calendar-10',
    name: 'calendar.json',
    mimeType: 'application/json',
    content: JSON.stringify(data),
  };
}
