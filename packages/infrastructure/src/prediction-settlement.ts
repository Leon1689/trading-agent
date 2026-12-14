import { z } from 'zod';
import {
  StrictBoundarySchema,
  KalshiSeriesSchema,
  PredictionMarketKeySchema,
  PredictionSettlementSchema,
} from '../../contracts/src/prediction-rules.ts';
import type { KalshiSeries, PredictionSettlement } from '../../contracts/src/prediction-rules.ts';
import type { ReadOnlyTransport } from './read-transport.ts';
import { instant, probability, upstreamObject } from './provider-values.ts';
import type { ProviderRow } from './provider-values.ts';

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}
const id = z
  .string()
  .regex(/^[A-Z0-9_.-]{1,200}$/)
  .refine((v) => v !== '.' && v !== '..');
const apiSource = z.object({
  name: z.string().min(1).max(500),
  url: z.string().nullable().optional(),
});
const series = z.object({
  ticker: id,
  contract_terms_url: z.string().nullable().optional(),
  settlement_sources: z.array(apiSource).max(100).nullish(),
  additional_prohibitions: z.array(z.string()).max(100).nullish(),
});
function reference(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('https://'))
    return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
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

// Derive the series from the event record. Never follow an upstream URL.
async function getSeries(
  row: ProviderRow,
  transport: ReadOnlyTransport,
  signal?: AbortSignal,
): Promise<KalshiSeries | null> {
  const key = id.safeParse(row.event_ticker);
  if (!key.success) return null;
  try {
    const payload = upstreamObject(
      await transport.get('kalshi', '/events/' + encodeURIComponent(key.data), {}, {}, signal),
    );
    const event = upstreamObject(payload.event);
    if (event.event_ticker !== key.data) return null;
    const seriesId = id.parse(event.series_ticker);
    signal?.throwIfAborted();
    const result = series.parse(
      upstreamObject(
        await transport.get('kalshi', '/series/' + encodeURIComponent(seriesId), {}, {}, signal),
      ).series,
    );
    if (result.ticker !== seriesId) return null;
    const terms = KalshiSeriesSchema.shape.terms.safeParse(result.contract_terms_url);
    return KalshiSeriesSchema.parse({
      eventId: key.data,
      seriesId,
      terms: terms.success ? terms.data : null,
      sources: (result.settlement_sources ?? []).map((s) => ({
        name: s.name,
        url: reference(s.url),
      })),
      prohibitions: result.additional_prohibitions ?? [],
    });
  } catch {
    signal?.throwIfAborted();
    // Missing secondary evidence does not turn verified primary terms into a different rule.
    return null;
  }
}
/** Do not infer equality, units, or a second bound from a market title. */
function strictBoundary(row: ProviderRow): z.infer<typeof StrictBoundarySchema> | null {
  const op = row.strike_type;
  const limit =
    op === 'greater' && row.cap_strike == null
      ? row.floor_strike
      : op === 'less' && row.floor_strike == null
        ? row.cap_strike
        : null;
  const primary = text(row.rules_primary);
  if (limit == null || !primary) return null;
  if (row.custom_strike != null) {
    // Some weather contracts repeat their city as metadata alongside the
    // numeric strike. Unknown custom conditions must remain uninterpreted.
    const city = z
      .strictObject({ City: z.string().trim().min(1).max(180), structured_city_id: z.uuid() })
      .safeParse(row.custom_strike);
    if (!city.success || !primary.includes(city.data.City)) return null;
  }
  const result = StrictBoundarySchema.safeParse({
    operator: op,
    threshold: typeof limit === 'number' && Number.isSafeInteger(limit) ? String(limit) : limit,
    equalityQualifies: false,
  });
  return result.success ? result.data : null;
}
export async function predictionSettlement(
  platform: 'kalshi' | 'polymarket',
  row: ProviderRow,
  transport: ReadOnlyTransport,
  signal?: AbortSignal,
): Promise<PredictionSettlement> {
  const key = PredictionMarketKeySchema.parse({
    platform,
    id: platform === 'kalshi' ? row.ticker : String(row.id ?? ''),
  });
  if (platform === 'polymarket')
    return PredictionSettlementSchema.parse({
      ...key,
      description: text(row.description),
      resolutionSource: text(row.resolutionSource),
      resolutionStatus: text(row.umaResolutionStatus),
      opensAt: instant(row.startDate),
      endsAt: instant(row.endDate),
      groupLabel: text(row.groupItemTitle),
      closedAt: instant(row.closedTime),
    });
  return PredictionSettlementSchema.parse({
    ...key,
    eventId: text(row.event_ticker),
    primary: text(row.rules_primary),
    supplement: text(row.rules_secondary),
    result: text(row.result),
    settlementValue: probability(row.settlement_value_dollars),
    opensAt: instant(row.open_time),
    closesAt: instant(row.close_time),
    expectedExpiration: instant(row.expected_expiration_time),
    latestExpiration: instant(row.latest_expiration_time),
    boundary: strictBoundary(row),
    expiration: instant(row.expiration_time),
    settledAt: instant(row.settlement_ts),
    series: await getSeries(row, transport, signal),
  });
}
