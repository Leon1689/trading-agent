/** Explicit synthetic sessions and events; no exchange calendar or market data claim. */
export function scheduleFixture(schedule = {}) {
  const dates = ['2026-03-05', '2026-03-06', '2026-03-09', '2026-03-10', '2026-03-11'];
  const sessions = dates.map((date, index) => ({
    date,
    openAt: `${date}T${index < 2 ? '14' : '13'}:30:00Z`,
    closeAt: `${date}T${index < 2 ? '21' : '20'}:00:00Z`,
  }));
  const rulePlan = {
    templateId: 'ANALYST_UPGRADE',
    symbol: 'AAA',
    tradeSymbol: 'AAA',
    direction: 'LONG',
    positionNotional: 1000,
    maxPositionNotional: 1000,
    schedule: {
      calendar: 'XNYS',
      timezone: 'America/New_York',
      frequency: 'DAILY',
      signalAt: 'SESSION_CLOSE',
      executeAt: 'NEXT_SESSION_OPEN',
      ...schedule,
    },
    risk: {
      takeProfitFraction: null,
      stopLossFraction: null,
      exitAt: 'SESSION_CLOSE',
      intrabarPolicy: null,
      maxHoldingSessions: null,
      pauseDrawdownFraction: null,
      pauseAction: 'BLOCK_NEW_ENTRIES',
      resume: 'MANUAL',
      earningsExclusionSessions: 0,
    },
    missingData: 'BLOCK',
  };
  const answers = {
    name: 'Synthetic time-policy acceptance',
    objective: 'Explicit synthetic research',
    budget: 10000,
    currency: 'USD',
    riskTolerance: 'MODERATE',
    horizonMonths: 12,
    maxPositionWeight: 1,
    rulePlan,
  };
  const event = {
    id: 'event-Friday',
    kind: 'ANALYST_UPGRADE',
    symbol: 'AAA',
    actor: null,
    topic: null,
    occurredAt: sessions[1].openAt,
    publishedAt: sessions[1].openAt,
    availableAt: sessions[1].openAt,
    sourceUrl: 'https://example.com/synthetic-event',
    source: 'SYNTHETIC_FIXTURE',
    verification: 'VERIFIED',
    evidence: 'Synthetic data, not an actual analyst or market fact',
    actual: null,
    forecast: null,
    previous: null,
    openMarket: null,
    eventDate: null,
  };
  const data = {
    currency: 'USD',
    calendarComplete: true,
    calendar: 'XNYS',
    timezone: rulePlan.schedule.timezone,
    sessions,
    bars: {
      AAA: dates.map((date, i) => ({
        date,
        open: 100 + i * 10,
        high: 110 + i * 10,
        low: 90 + i * 10,
        close: 105 + i * 10,
      })),
    },
    priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED_OHLC',
    events: [event],
    eventsComplete: true,
    source: 'Explicit synthetic schedule fixture',
    asOf: sessions.at(-1).closeAt,
    shareMode: 'WHOLE',
    endPosition: 'MARK_TO_MARKET',
  };
  return {
    answers,
    parameterSources: Object.fromEntries(Object.keys(answers).map((key) => [key, 'USER'])),
    data,
    costs: { costBps: 0, annualRiskFreeRate: 0, periodsPerYear: 252 },
  };
}
