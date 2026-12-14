import { allocationSnapshot, allocationConfiguration } from './strategy-allocation-fixture.js';
export function allocationOption(underlyingSymbol, right, strikeMinor, quantity, priceMinor) {
  const symbol =
    underlyingSymbol + '990115' + right[0] + String(Number(strikeMinor) * 10).padStart(8, '0');
  return {
    symbol,
    underlyingSymbol,
    expiration: '2099-01-15',
    right,
    strikeMinor,
    multiplier: 100,
    quantity,
    priceMinor,
  };
}
export function allocationOrder(
  orderId,
  symbol,
  side,
  positionEffect,
  remainingQuantity,
  limitPriceMinor,
  cashReservedMinor,
) {
  return {
    orderId,
    symbol,
    side,
    positionEffect,
    remainingQuantity,
    limitPriceMinor,
    cashReservedMinor,
  };
}
export function mixedAllocation() {
  const call = allocationOption('AAA', 'CALL', '5000', -1, '200');
  const put = allocationOption('BBB', 'PUT', '1000', -1, '125');
  const fund = allocationOption('FUND', 'CALL', '2000', 1, '50');
  const plan = {
    ...allocationConfiguration(),
    name: 'Synthetic asset mix',
    capitalMinor: '1000000',
    schedule: { kind: 'WEEKLY', weekday: 2, timeZone: 'Asia/Shanghai', localTime: '09:00' },
    sleeves: [
      {
        strategyVersionId: 'v1',
        weightBps: 5000,
        targets: [
          { symbol: 'FUND', assetClass: 'ETF', weightBps: 2000 },
          { symbol: fund.symbol, assetClass: 'OPTION', weightBps: 200 },
        ],
      },
      {
        strategyVersionId: 'v2',
        weightBps: 5000,
        targets: [{ symbol: 'FUND', assetClass: 'ETF', weightBps: 1000 }],
      },
    ],
  };
  const snapshot = {
    ...allocationSnapshot(),
    cashMinor: '1000000',
    positions: [
      { symbol: 'AAA', quantity: 130, assetClass: 'STOCK', priceMinor: '1000' },
      { symbol: 'BBB', quantity: 10, assetClass: 'STOCK', priceMinor: '1000' },
      { symbol: 'FUND', quantity: 0, assetClass: 'ETF', priceMinor: '2500' },
    ],
    completeLongOnlyStocks: false,
    noOpenOrdersOrOtherObligations: false,
    mixed: {
      cashBasis: 'GROSS_BEFORE_RESERVES',
      delivery: 'STANDARD_PHYSICAL_FULL_COVER',
      completePositionsAndOrders: true,
      feesIncluded: true,
      noOtherObligations: true,
      options: [call, put, fund],
      orders: [
        allocationOrder('O1', put.symbol, 'SELL', 'OPEN', 1, '115', '25'),
        allocationOrder('O2', put.symbol, 'BUY', 'CLOSE', 1, '100', '10025'),
        allocationOrder('O3', 'BBB', 'BUY', 'OPEN', 2, '950', '1925'),
      ],
    },
  };
  return { plan, snapshot, call, put, fund };
}
