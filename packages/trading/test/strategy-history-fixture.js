import { PaperExecution } from '../paper.js';
import { resolveConfig } from '../config.js';
export const historyScopes = ['portfolio', 'compute', 'researchWrite', 'broker'];
export function settlementFixture(versionId, kind = 'ACTUAL') {
  const option = 'TEST261218C00060000';
  const stock = (quantity, marketValueCents) => ({ symbol: 'TEST', quantity, marketValueCents });
  const call = (marketValueCents) => ({ symbol: option, quantity: -1, marketValueCents });
  const accountLabel = 'SYNTHETIC-STATEMENT-USD';
  return {
    schemaVersion: 1,
    versionId,
    kind,
    sourceId: 'S236-MIXED-1',
    sourceLabel: '合成股票期权对账样本',
    accountLabel,
    asOf: '2026-12-03T00:01:00Z',
    currency: 'USD',
    cashFlows: 'PRESENT',
    cashFlowAdjustment: {
      timing: 'BEFORE_END_VALUATION',
      complete: true,
      sourceRef: 'synthetic-flow',
      flows: [{ id: 'cash1', date: '2026-11-02', amountCents: 10000 }],
    },
    settlement: {
      complete: true,
      sourceRef: 'SYNTHETIC-MATCH-1',
      accountLabel,
      versionId,
      instruments: [
        { symbol: 'TEST', assetClass: 'STOCK' },
        {
          symbol: option,
          assetClass: 'OPTION',
          underlying: 'TEST',
          right: 'CALL',
          expiration: '2026-12-18',
          strike: '60.00',
          multiplier: 100,
          standardDeliverableVerified: true,
        },
      ],
      executions: [
        { executionId: 'buy', priceCents: 5000 },
        { executionId: 'write', priceCents: 125 },
        { executionId: 'close', priceCents: 70 },
        { executionId: 'sell', priceCents: 6000 },
      ],
      otherCash: [
        { id: 'income1', date: '2026-11-15', kind: 'DIVIDEND', amountCents: 150 },
        { id: 'tax1', date: '2026-11-16', kind: 'TAX', amountCents: -20 },
      ],
    },
    points: [
      { date: '2026-08-31', cashCents: 100000, valueCents: 100000, positions: [] },
      { date: '2026-09-03', cashCents: 100000, valueCents: 100000, positions: [] },
      {
        date: '2026-11-02',
        cashCents: 72485,
        valueCents: 113485,
        positions: [stock(10, 50000), call(-9000)],
      },
      {
        date: '2026-11-16',
        cashCents: 72615,
        valueCents: 102615,
        positions: [stock(10, 48000), call(-18000)],
      },
      { date: '2026-12-02', cashCents: 77595, valueCents: 132595, positions: [stock(8, 55000)] },
    ],
    trades: [
      {
        date: '2026-10-30',
        executionId: 'buy',
        symbol: 'TEST',
        quantity: 10,
        feeCents: 5,
        reason: '合成买入',
      },
      {
        date: '2026-11-02',
        executionId: 'write',
        symbol: option,
        quantity: -1,
        feeCents: 10,
        reason: '合成备兑',
      },
      {
        date: '2026-11-24',
        executionId: 'close',
        symbol: option,
        quantity: 1,
        feeCents: 15,
        reason: '合成平仓',
      },
      {
        date: '2026-12-02',
        executionId: 'sell',
        symbol: 'TEST',
        quantity: -2,
        feeCents: 5,
        reason: '合成卖出',
      },
    ],
  };
}
export function localHistoryFixture(store, versionId) {
  const paper = new PaperExecution(
    store,
    resolveConfig({ execution: { mode: 'LOCAL_PAPER' } }),
    () => Date.parse('2026-11-06T15:00:00Z'),
  );
  const id = paper.createAccount({
    name: 'S236 专用合成账户',
    currency: 'USD',
    initialCash: '1000.00',
  }).id;
  const option = 'TEST261218C00060000';
  function add(input, eventId) {
    const draft = paper.preview({
      accountId: id,
      symbol: 'TEST',
      assetClass: 'STOCK',
      side: 'BUY',
      positionEffect: 'OPEN',
      quantity: 10,
      type: 'LIMIT',
      limitPrice: '10.00',
      currency: 'USD',
      timeInForce: 'GTC',
      session: 'REGULAR',
      estimatedFees: '1.00',
      ...input,
    });
    paper.confirm(draft);
    const row = store.require('order', draft.id);
    return paper.fill({
      id: draft.id,
      revision: row.revision,
      quantity: row.remainingQuantity,
      price: row.order.limitPrice,
      fee: '1.00',
      eventId,
    });
  }
  add({}, 'S236-local-stock');
  add(
    {
      symbol: option,
      assetClass: 'OPTION',
      quantity: 1,
      limitPrice: '1.00',
      contract: {
        right: 'CALL',
        underlying: 'TEST',
        multiplier: 100,
        strike: '60.00',
        expiration: '2026-12-18',
        standardDeliverableVerified: true,
      },
    },
    'S236-local-call',
  );
  const revision = paper.account(id).revision;
  return {
    allowedScopes: historyScopes,
    versionId,
    accountId: id,
    revision,
    valuations: {
      sourceRef: 'S236-local-mark-v1',
      asOf: '2026-12-03T00:05:00Z',
      points: [
        { date: '2026-11-02', marks: [] },
        {
          date: '2026-11-16',
          marks: [
            { symbol: 'TEST', priceCents: 1100 },
            { symbol: option, priceCents: 125 },
          ],
        },
        {
          date: '2026-12-02',
          marks: [
            { symbol: 'TEST', priceCents: 1200 },
            { symbol: option, priceCents: 150 },
          ],
        },
      ],
    },
  };
}
