import { createTaskRuntime } from '../task-composition.js';
export async function seedResearchFollow(runtime) {
  const portfolio = runtime.service.portfolios.save({
    name: 'Private DU123 portfolio',
    note: 'api_key=synthetic-private-text',
    weights: { AAA: 0.6, BBB: 0.4 },
  });
  const tasks = createTaskRuntime({
    store: runtime.service.store,
    limits: runtime.service.config.limits,
  }).tasks;
  const answers = {
    name: 'Private research strategy DU123',
    objective: 'Synthetic proportional research',
    budget: 10000,
    currency: 'USD',
    riskTolerance: 'MODERATE',
    horizonMonths: 12,
    maxPositionWeight: 1,
    weights: { AAA: 0.6, BBB: 0.4 },
  };
  const result = await tasks.design_strategy(
    {
      intent: 'Synthetic explicit proportional strategy',
      answers,
      parameterSources: Object.fromEntries(Object.keys(answers).map((k) => [k, 'USER'])),
      previewOnly: false,
    },
    { allowedScopes: ['portfolio', 'researchWrite'] },
  );
  return {
    portfolio: { kind: 'PORTFOLIO', id: portfolio.id, version: portfolio.revision },
    strategy: {
      kind: 'STRATEGY',
      id: result.data.strategy.id,
      version: result.data.strategy.version,
    },
    request: {
      source: { kind: 'PORTFOLIO', id: portfolio.id, version: portfolio.revision },
      capitalMinor: '1000000',
      participationBps: 5000,
      cashReserveMinor: '10000',
      feePerOrderMinor: '100',
      minimumTradeMinor: '100',
      maxSnapshotAgeSeconds: 86400,
      currencyReviewed: true,
      allowedScopes: ['portfolio', 'compute'],
      snapshot: {
        currency: 'USD',
        authority: 'USER_SUPPLIED_RESEARCH',
        asOf: new Date().toISOString(),
        source: 'EXPLICIT_SYNTHETIC_FIXTURE',
        cashMinor: '800000',
        positions: [
          { symbol: 'AAA', quantity: 40, priceMinor: '10000' },
          { symbol: 'BBB', quantity: 0, priceMinor: '20000' },
        ],
        completeLongOnlyStocks: true,
        noOpenOrdersOrOtherObligations: true,
      },
    },
  };
}
