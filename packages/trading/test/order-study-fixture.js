export const instant = Date.parse('2026-12-12T00:00:00Z');
export const iso = (ms = 0) => new Date(instant + ms).toISOString();
export const access = {
  accountId: 'DU1',
  allowedScopes: ['compute', 'portfolio', 'trade', 'researchWrite'],
};
export const leg = {
  conid: 10,
  symbol: 'TEST',
  side: 'SELL',
  ratio: 1,
  assetClass: 'STOCK',
  positionEffect: 'CLOSE',
};
export const option = {
  ...leg,
  conid: 11,
  side: 'BUY',
  ratio: 2,
  positionEffect: 'OPEN',
  assetClass: 'OPTION',
  right: 'CALL',
  strike: '99.95',
  multiplier: 100,
  expiration: '2027-01-01',
};
export const stop = { trigger: '90', limit: '89.00' };
export const profit = { trigger: '110', limit: '111.00' };
export const oco = { kind: 'OCO', leg, stop, profit, mutualExclusion: 'ON_TRIGGER' };
export const combo = {
  kind: 'COMBO',
  legs: [{ ...leg, ratio: 3 }, option],
  atomic: true,
  netSide: 'MAX_DEBIT',
  netLimit: '101.00',
};
export const cross = {
  kind: 'PRICE_CONDITION',
  leg,
  reference: { symbol: 'INDEX', conid: 12, assetClass: 'STOCK' },
  operator: 'GTE',
  threshold: '15.00',
  limit: '98.00',
};
export const study = (rule = oco, overrides = {}, requestId = 'example') => ({
  ...access,
  requestId,
  acknowledgedStudyOnly: true,
  spec: {
    name: 'Local scenario',
    accountId: 'DU1',
    currency: 'USD',
    environment: 'IBKR_PAPER',
    timeInForce: 'DAY',
    session: 'REGULAR',
    units: 2,
    startsAt: iso(-600000),
    expiresAt: iso(3600000),
    maxAgeSeconds: 300,
    fees: '1.25',
    rule,
    ...overrides,
  },
});
export const quote = {
  conid: 10,
  symbol: 'TEST',
  bid: '100',
  ask: '100.02',
  last: '90',
  unit: 'PER_SHARE',
};
export const optionQuote = {
  conid: 11,
  symbol: 'TEST',
  bid: '2',
  ask: '2.00',
  last: '2',
  unit: 'PER_UNDERLYING_UNIT',
};
export const refQuote = {
  ...quote,
  conid: 12,
  symbol: 'INDEX',
  bid: '15',
  ask: '15.10',
  last: '15',
};
export function mutation({ record }) {
  return { ...access, id: record.id, revision: record.revision };
}
export function event(row, prices = [quote], other = {}) {
  return {
    ...mutation(row),
    acknowledgedStudyOnly: true,
    observation: {
      eventId: 'q1',
      source: 'local',
      authority: 'SYNTHETIC',
      asOf: iso(),
      currency: 'USD',
      session: 'REGULAR',
      prices,
      ...other,
    },
  };
}
