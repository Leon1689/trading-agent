export const overviewRequest = {
  exchange: 'NASDAQ',
  indices: ['^GSPC', '^VIX'],
  treasury: { from: '2026-12-01', to: '2026-12-04' },
};
export function overviewResponse(url) {
  const endpoint = new URL(url);
  if (endpoint.pathname.endsWith('/exchange-market-hours'))
    return [
      {
        exchange: 'NASDAQ',
        openingHour: '09:30 AM -05:00',
        closingHour: '04:00 PM -05:00',
        timezone: 'America/New_York',
        isMarketOpen: false,
      },
    ];
  if (endpoint.pathname.endsWith('/quote'))
    return [
      {
        symbol: endpoint.searchParams.get('symbol'),
        price: '6000.25',
        change: '0',
        changePercentage: '0',
        timestamp: 1796403600,
      },
    ];
  if (endpoint.pathname.endsWith('/treasury-rates'))
    return [{ date: '2026-12-04', year2: '4.0', year10: '4.2' }];
  throw new Error('Unexpected synthetic endpoint');
}
