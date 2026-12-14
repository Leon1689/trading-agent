export const revisionAnswers = {
  name: 'Synthetic research strategy',
  objective: 'Research only',
  budget: 10000,
  currency: 'USD',
  riskTolerance: 'MODERATE',
  horizonMonths: 12,
  maxPositionWeight: 0.1,
  rulePlan: {
    templateId: 'BREAKOUT_HIGH',
    symbol: 'AAA',
    tradeSymbol: 'AAA',
    direction: 'LONG',
    positionNotional: 1000,
    maxPositionNotional: 1000,
    lookbackSessions: 20,
    schedule: {
      calendar: 'XNYS',
      timezone: 'America/New_York',
      frequency: 'DAILY',
      signalAt: 'SESSION_CLOSE',
      executeAt: 'NEXT_SESSION_OPEN',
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
  },
};
export const revisionSources = Object.fromEntries(
  Object.keys(revisionAnswers).map((key) => [key, 'USER']),
);

export function revisionRuleData() {
  const dates = [];
  for (let day = 2; day <= 30; day++) {
    const date = `2026-01-${String(day).padStart(2, '0')}`;
    if (![0, 6].includes(new Date(date + 'T00:00:00Z').getUTCDay())) dates.push(date);
  }
  return {
    currency: 'USD',
    calendarComplete: true,
    calendar: 'XNYS',
    timezone: 'America/New_York',
    sessions: dates.map((date) => ({
      date,
      openAt: date + 'T14:30:00Z',
      closeAt: date + 'T21:00:00Z',
    })),
    bars: Object.fromEntries(
      ['AAA', 'BENCH'].map((symbol) => [
        symbol,
        dates.map((date, index) => ({
          date,
          open: 100 + index,
          close: 101 + index,
          high: 101.5 + index,
          low: 99 + index,
        })),
      ]),
    ),
    priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED_OHLC',
    events: [],
    eventsComplete: true,
    source: 'SYNTHETIC local rule replay fixture; declared calendar only',
    asOf: '2026-02-01T00:00:00Z',
    shareMode: 'WHOLE',
    endPosition: 'LIQUIDATE_AT_LAST_CLOSE',
  };
}
