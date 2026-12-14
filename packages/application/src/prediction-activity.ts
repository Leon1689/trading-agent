import {
  PredictionActivityBoardSchema,
  PredictionActivityRowSchema,
} from '../../contracts/src/prediction-activity.ts';
import type {
  PredictionActivityRow,
  PredictionActivityBoard,
} from '../../contracts/src/prediction-activity.ts';
import { rankPredictionActivity } from '../../domain/src/prediction-activity.ts';

/** Add a deterministic view to an already scoped provider page; this never fetches or trades. */
export function buildPredictionActivityBoard(
  values: readonly unknown[],
  platform: 'kalshi' | 'polymarket',
): PredictionActivityBoard {
  const valid: PredictionActivityRow[] = [];
  let invalidCount = 0;
  for (const value of values) {
    const parsed = PredictionActivityRowSchema.safeParse(value);
    if (
      !parsed.success ||
      parsed.data.platform !== platform ||
      parsed.data.activity.platform !== platform ||
      parsed.data.id !== parsed.data.activity.marketId
    ) {
      invalidCount++;
      continue;
    }
    valid.push(parsed.data);
  }
  const counts = new Map<string, number>();
  for (const row of valid) counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
  const unique = valid.filter((row) => counts.get(row.id) === 1);
  invalidCount += valid.length - unique.length;
  return PredictionActivityBoardSchema.parse({
    version: 1,
    platform,
    coverage: 'RETURNED_PAGE_ONLY',
    inputCount: values.length,
    invalidCount,
    rows: unique.map((row) => ({
      id: row.id,
      title: typeof row.title === 'string' ? row.title : row.id,
      metadataUpdatedAt: typeof row.metadataUpdatedAt === 'string' ? row.metadataUpdatedAt : null,
      outcomes: Array.isArray(row.outcomes)
        ? row.outcomes.flatMap((value) =>
            value &&
            typeof value === 'object' &&
            'label' in value &&
            typeof value.label === 'string'
              ? [value.label]
              : [],
          )
        : [],
      activity: row.activity,
    })),
    volumeOrder: rankPredictionActivity(unique, 'volume').rows.map((row) => row.id),
    moversOrder: rankPredictionActivity(unique, 'movers').rows.map((row) => row.id),
  });
}
