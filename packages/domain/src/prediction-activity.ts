export interface PredictionActivityRankingRow {
  id: string;
  platform: string;
  activity: {
    volume: {
      value: number | null;
      unit: string;
      window?: { quantity: string; requestedStartAt: string; requestedEndAt: string };
    };
    change: {
      percentagePoints: number | null;
      window?: { requestedStartAt: string; requestedEndAt: string };
    };
  };
}

/** Rank only a single returned page with one source/unit; never combine exchanges or mutate input. */
export function rankPredictionActivity<T extends PredictionActivityRankingRow>(
  rows: readonly T[],
  ranking: 'volume' | 'movers',
):
  | { rows: never[]; excluded: number; reason: string }
  | { rows: T[]; excluded: number; reason: null } {
  const identityCounts = new Map<string, number>();
  for (const row of rows) identityCounts.set(row.id, (identityCounts.get(row.id) ?? 0) + 1);
  const metric = (row: T): number | string | null =>
    ranking === 'volume'
      ? (row.activity.volume.window?.quantity ?? row.activity.volume.value)
      : row.activity.change.percentagePoints;
  const eligible = rows.filter((row) => identityCounts.get(row.id) === 1 && metric(row) !== null);
  const comparable = new Set(
    eligible.map(
      (row) => `${row.platform}:${ranking === 'volume' ? row.activity.volume.unit : 'PP'}`,
    ),
  );
  if (comparable.size > 1)
    return { rows: [], excluded: rows.length, reason: 'INCOMPARABLE_UNITS_OR_PLATFORMS' };
  {
    const windows = new Set(
      eligible.map((row) => {
        const statisticsWindow =
          ranking === 'movers' ? row.activity.change.window : row.activity.volume.window;
        return statisticsWindow
          ? `${statisticsWindow.requestedStartAt}/${statisticsWindow.requestedEndAt}`
          : 'SOURCE_ROLLING_WINDOW_ENDPOINTS_UNKNOWN';
      }),
    );
    if (windows.size > 1)
      return { rows: [], excluded: rows.length, reason: 'INCOMPARABLE_WINDOWS' };
  }
  const ranked = [...eligible].sort((a, b) => {
    const left = metric(a);
    const right = metric(b);
    if (left === null || right === null) return 0;
    const units = (value: string | number): bigint => {
      const [whole, fraction = ''] = String(value).split('.');
      return BigInt(whole!) * 10n ** 28n + BigInt(fraction.padEnd(28, '0'));
    };
    const delta =
      ranking === 'movers'
        ? Math.abs(Number(right)) - Math.abs(Number(left))
        : typeof left === 'string' && typeof right === 'string'
          ? units(right) > units(left)
            ? 1
            : units(right) < units(left)
              ? -1
              : 0
          : Number(right) - Number(left);
    return delta || a.id.localeCompare(b.id, 'en');
  });
  return { rows: ranked, excluded: rows.length - ranked.length, reason: null };
}
