export const arenaAccess = ['portfolio', 'compute'];
export const arenaRange = { from: '2026-11-02', to: '2026-12-02' };
export async function seedArena(tasks, count = 7) {
  const records = [];
  for (let index = 0; index < count; index++) {
    const allowedScopes = [...arenaAccess, 'researchWrite', ...(index === 6 ? ['files'] : [])];
    const answers = {
      name: `Synthetic strategy ${index + 1}`,
      objective: 'Fixture only',
      budget: 1000,
      currency: 'USD',
      riskTolerance: 'CONSERVATIVE',
      horizonMonths: 12,
      maxPositionWeight: 1,
      weights: { TEST: 1 },
    };
    const strategy = await tasks.design_strategy(
      {
        intent: 'Synthetic local research fixture',
        previewOnly: false,
        answers,
        parameterSources: Object.fromEntries(Object.keys(answers).map((key) => [key, 'USER'])),
      },
      { allowedScopes },
    );
    if (!strategy.data?.strategy?.id || strategy.data.strategy.status !== 'READY')
      throw new Error('Fixture strategy was not explicitly accepted');
    const result = await tasks.backtest_strategy(
      {
        strategyVersionId: strategy.data.strategy.id,
        weights: { TEST: 1 },
        capital: 1000,
        range: arenaRange,
        costs: { costBps: 0, annualRiskFreeRate: 0, periodsPerYear: 252 },
        rebalance: 'NONE',
        series: {
          TEST: [
            { date: '2026-11-02', adjustedClose: 100 },
            { date: '2026-11-06', adjustedClose: 120 },
            { date: '2026-11-16', adjustedClose: 90 },
            { date: '2026-11-24', adjustedClose: 100 },
            { date: '2026-12-02', adjustedClose: 120 + index * 3 },
          ],
        },
        saveRun: true,
      },
      { allowedScopes },
    );
    if (!result.data?.runId) throw new Error('Fixture backtest failed: ' + JSON.stringify(result));
    records.push({
      strategyId: strategy.data.strategy.strategyId,
      versionId: strategy.data.strategy.id,
      runId: result.data.runId,
    });
  }
  return records;
}
