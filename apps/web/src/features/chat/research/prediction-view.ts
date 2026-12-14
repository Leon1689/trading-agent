import { z } from 'zod';
import { PredictionBookViewSchema } from '../../../../../../packages/contracts/src/prediction-depth.ts';
export type PredictionBookView = z.infer<typeof PredictionBookViewSchema>;
export type DepthView =
  { status: 'missing' | 'invalid' } | { status: 'available'; book: PredictionBookView };

/** Validate again at the view boundary: old persisted task results may predate adapters. */
export function predictionDepth(value: unknown, marketId: unknown): DepthView {
  if (value === null || value === undefined) return { status: 'missing' };
  const parsed = PredictionBookViewSchema.safeParse(value);
  if (!parsed.success || parsed.data.marketId !== marketId) return { status: 'invalid' };
  const data = parsed.data;
  return { status: 'available', book: data };
}

export function predictionSourceUrl(value: unknown, platform: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    const hosts =
      platform === 'polymarket'
        ? ['polymarket.com', 'www.polymarket.com', 'gamma-api.polymarket.com']
        : platform === 'kalshi'
          ? ['kalshi.com', 'www.kalshi.com', 'api.elections.kalshi.com', 'external-api.kalshi.com']
          : [];
    return url.protocol === 'https:' &&
      hosts.includes(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      !url.hash
      ? url.href
      : null;
  } catch {
    return null;
  }
}
