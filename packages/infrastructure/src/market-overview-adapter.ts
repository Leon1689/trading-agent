import { z } from 'zod';
import {
  MarketOverviewInputSchema,
  MarketOverviewSchema,
} from '../../contracts/src/market-overview.ts';
import type { MarketOverview } from '../../contracts/src/market-overview.ts';
import { FmpQuoteRowSchema } from '../../contracts/src/market-source.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';
import { instant, reject, rows } from './provider-values.ts';
import type { ReadOnlyTransport } from './read-transport.ts';

const optionalText = z.string().min(1).max(160).nullish();
const hoursSchema = z.object({
  exchange: z.string(),
  openingHour: optionalText,
  closingHour: optionalText,
  timezone: optionalText,
  isMarketOpen: z.boolean().nullish(),
});
const maturities = [
  'month1',
  'month2',
  'month3',
  'month6',
  'year1',
  'year2',
  'year3',
  'year5',
  'year7',
  'year10',
  'year20',
  'year30',
] as const;
function numberText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    !/^-?\d+(?:\.\d+)?$/.test(String(value)) ||
    !Number.isFinite(Number(value))
  )
    reject('UPSTREAM_SCHEMA', 'Overview numeric value is invalid', 502);
  return String(value);
}
/** Fixed read paths only. Each failed component is isolated without replacing it with sample data. */
export async function readMarketOverview(
  input: unknown,
  get: ReadOnlyTransport['get'],
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<MarketOverview> {
  const request = MarketOverviewInputSchema.parse(input);
  const report: MarketOverview = {
    source: 'fmp',
    requested: request,
    status: 'UNAVAILABLE',
    generatedAt: new Date().toISOString(),
    hours: null,
    indices: [],
    treasury: [],
    issues: [],
  };
  function timing(asOf: string | null = null): {
    asOf: string | null;
    receivedAt: string;
    feedDelaySeconds: null;
  } {
    // Fetch time and endpoint marketing claims do not establish a licensed feed's latency.
    return { asOf, receivedAt: new Date().toISOString(), feedDelaySeconds: null };
  }
  async function component(name: string, work: () => Promise<void>): Promise<void> {
    signal?.throwIfAborted();
    try {
      await work();
    } catch (error) {
      signal?.throwIfAborted();
      report.issues.push({
        component: name,
        code: error instanceof ProviderError ? error.code : 'UPSTREAM_SCHEMA',
      });
    }
    signal?.throwIfAborted();
  }
  await component('hours', async () => {
    const result = rows(
      await get('fmp', '/exchange-market-hours', { exchange: request.exchange }, headers, signal),
    );
    if (result.length !== 1) reject('UPSTREAM_IDENTITY', 'Expected one exchange status', 502);
    const row = hoursSchema.parse(result[0]);
    if (row.exchange !== request.exchange)
      reject('UPSTREAM_IDENTITY', 'Exchange identity differs', 502);
    if (row.timezone) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: row.timezone });
      } catch {
        reject('UPSTREAM_SCHEMA', 'Exchange timezone is invalid', 502);
      }
    }
    report.hours = {
      exchange: request.exchange,
      openingHour: row.openingHour ?? null,
      closingHour: row.closingHour ?? null,
      timezone: row.timezone ?? null,
      isMarketOpen: row.isMarketOpen ?? null,
      timing: timing(),
    };
  });
  for (const symbol of request.indices)
    await component(symbol, async () => {
      const result = FmpQuoteRowSchema.array().parse(
        rows(await get('fmp', '/quote', { symbol }, headers, signal)),
      );
      if (result.length !== 1 || result[0]?.symbol !== symbol)
        reject('UPSTREAM_IDENTITY', 'Index identity differs', 502);
      const row = result[0];
      report.indices.push({
        symbol,
        value: numberText(row.price),
        change: numberText(row.change),
        changePercentage: numberText(row.changePercentage),
        unit: 'INDEX_POINTS',
        timing: timing(instant(row.timestamp)),
      });
    });
  if (request.treasury)
    await component('treasury', async () => {
      const result = rows(await get('fmp', '/treasury-rates', request.treasury!, headers, signal));
      if (result.length > 90) reject('UPSTREAM_LIMIT', 'Too many Treasury observations', 502);
      const dates = new Set<string>();
      const received = timing();
      const observations = result.map((row) => {
        const date = z.iso.date().parse(row.date);
        if (date < request.treasury!.from || date > request.treasury!.to || dates.has(date))
          reject('UPSTREAM_RANGE', 'Duplicate or out-of-range Treasury date', 502);
        dates.add(date);
        const rates = Object.fromEntries(
          maturities.map((key) => [key, numberText(row[key])]),
        ) as MarketOverview['treasury'][number]['rates'];
        return { date, rates, unit: 'PROVIDER_NATIVE_UNVERIFIED' as const, timing: received };
      });
      if (!observations.length)
        reject('NO_DATA', 'No Treasury observations in requested range', 502);
      report.treasury = observations.sort((a, b) => b.date.localeCompare(a.date));
    });
  report.generatedAt = new Date().toISOString();
  report.status =
    !report.hours && !report.indices.length && !report.treasury.length
      ? 'UNAVAILABLE'
      : report.issues.length
        ? 'PARTIAL'
        : 'AVAILABLE';
  return MarketOverviewSchema.parse(report);
}
