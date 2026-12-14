import { z } from 'zod';
import { PredictionActivitySchema } from '../../contracts/src/prediction-activity.ts';
import type { PredictionActivity } from '../../contracts/src/prediction-activity.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';
const numeric = z
  .union([z.number().finite(), z.string().regex(/^-?\d+(?:\.\d+)?$/)])
  .transform(Number)
  .refine(Number.isFinite);
function number(value: unknown, field: string, min = 0, max = 1e15): number | null {
  if (value === undefined || value === null) return null;
  const parsed = numeric.refine((value) => value >= min && value <= max).safeParse(value);
  if (!parsed.success)
    throw new ProviderError('UPSTREAM_SCHEMA', `Prediction activity ${field} is invalid`, 502);
  return parsed.data;
}
/** Source statistics are not trade authority, executable liquidity or objective probabilities. */
export function predictionActivity(
  platform: 'kalshi' | 'polymarket',
  marketId: string,
  row: Record<string, unknown>,
): PredictionActivity {
  const kalshi = platform === 'kalshi';
  const volumeField = kalshi ? 'volume_24h_fp' : 'volume24hr';
  const volume = number(row[volumeField], volumeField);
  const latest = kalshi ? number(row.last_price_dollars, 'last_price_dollars', 0, 1) : null;
  const previous = kalshi
    ? number(row.previous_price_dollars, 'previous_price_dollars', 0, 1)
    : null;
  const notional = kalshi ? number(row.notional_value_dollars, 'notional_value_dollars') : null;
  const knownBasis =
    kalshi &&
    row.market_type === 'binary' &&
    notional === 1 &&
    latest !== null &&
    previous !== null;
  const liquidityField =
    row.liquidityNum !== undefined && row.liquidityNum !== null ? 'liquidityNum' : 'liquidity';
  const liquidity = kalshi ? null : number(row[liquidityField], liquidityField);
  const missing = [
    'statistics_window_endpoints_not_supplied',
    'market_update_is_not_statistics_timestamp',
  ];
  if (volume === null) missing.push('volume_24h_unavailable');
  if (!kalshi)
    missing.push(
      'volume_and_liquidity_units_unverified',
      'price_change_outcome_and_units_unverified',
    );
  if (!knownBasis) missing.push('outcome_price_change_unavailable');
  if (liquidity === null) missing.push('aggregate_liquidity_unavailable');
  return PredictionActivitySchema.parse({
    version: 1,
    platform,
    marketId,
    durationHours: 24,
    windowStart: null,
    windowEnd: null,
    windowBasis: 'SOURCE_ROLLING_WINDOW_ENDPOINTS_UNKNOWN',
    volume: {
      value: volume,
      unit: kalshi ? 'CONTRACTS' : 'SOURCE_UNIT_UNSPECIFIED',
      sourceField: volumeField,
    },
    change: {
      percentagePoints: knownBasis ? Number(((latest - previous) * 100).toFixed(10)) : null,
      outcomeIndex: knownBasis ? 0 : null,
      outcomeLabel: knownBasis ? String(row.yes_sub_title || 'Yes') : null,
      basis: knownBasis ? 'DERIVED_YES_LAST_TRADE' : 'UNAVAILABLE',
      estimated: knownBasis,
      sourceFields: kalshi
        ? ['last_price_dollars', 'previous_price_dollars', 'market_type', 'notional_value_dollars']
        : ['oneDayPriceChange'],
      rawSourceValue: kalshi
        ? null
        : number(row.oneDayPriceChange, 'oneDayPriceChange', -1e15, 1e15),
    },
    liquidity: {
      reportedValue: liquidity,
      unit: liquidity === null ? 'UNAVAILABLE' : 'SOURCE_UNIT_UNSPECIFIED',
      sourceField: kalshi ? null : liquidityField,
      yesBidContracts: kalshi ? number(row.yes_bid_size_fp, 'yes_bid_size_fp') : null,
      yesAskContracts: kalshi ? number(row.yes_ask_size_fp, 'yes_ask_size_fp') : null,
    },
    missing,
  });
}
