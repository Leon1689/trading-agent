import { QuantError } from './quant-errors.ts';
export const greekKeys = [
  'delta',
  'gamma',
  'thetaPerDay',
  'vegaPerPercentagePoint',
  'rhoPerPercentagePoint',
] as const;
export type GreekKey = (typeof greekKeys)[number];
export type SignedGreeks = Record<GreekKey, number | null>;
export interface RiskPosition {
  id: string;
  symbol: string;
  assetClass: 'STOCK' | 'OPTION';
  currency?: string;
  signedQuantity: number;
  multiplier?: number;
  price?: number | null;
  underlyingSpot?: number | null;
  sector?: string | null;
  greeks?: Partial<Record<GreekKey, number | null>> | null;
}
export interface PortfolioRiskInput {
  currency: string;
  cash: number;
  positions: RiskPosition[];
}
const zeros = (): SignedGreeks => ({
  delta: 0,
  gamma: 0,
  thetaPerDay: 0,
  vegaPerPercentagePoint: 0,
  rhoPerPercentagePoint: 0,
});

/** Signed contracts × verified multiplier × per-unit Greeks, grouped by underlying. */
export function portfolioRiskDomain(input: PortfolioRiskInput): PortfolioRiskReport {
  const bySymbol: Record<string, SignedGreeks> = Object.create(null);
  const bySector: Record<string, number> = Object.create(null);
  const missing: string[] = [];
  const ids = new Set<string>();
  let netValue = 0;
  let grossValue = 0;
  let netDollarDelta = 0;
  let valuationKnown = true;
  let dollarDeltaKnown = true;
  const rows = input.positions.map((raw) => {
    if (ids.has(raw.id)) throw new QuantError('Duplicate position id', 'DUPLICATE_CONFLICT');
    ids.add(raw.id);
    if (raw.currency !== undefined && raw.currency !== input.currency)
      throw new QuantError(
        'Cross-currency risk must be evaluated separately; supply validated FX conversions explicitly',
      );
    const multiplier = raw.assetClass === 'STOCK' ? 1 : raw.multiplier;
    if (multiplier === undefined) throw new QuantError('Option multiplier is required');
    const price = raw.price ?? null;
    const value = price === null ? null : price * raw.signedQuantity * multiplier;
    if (value === null) {
      valuationKnown = false;
      missing.push(`${raw.id}: price`);
    } else {
      netValue += value;
      grossValue += Math.abs(value);
    }
    const sector = raw.sector || 'UNKNOWN';
    bySector[sector] = (bySector[sector] ?? 0) + (value === null ? 0 : Math.abs(value));
    const greeks = raw.assetClass === 'STOCK' ? { ...zeros(), delta: 1 } : (raw.greeks ?? {});
    const total = bySymbol[raw.symbol] ?? (bySymbol[raw.symbol] = zeros());
    const signed = zeros();
    for (const key of greekKeys) {
      const greek = greeks[key] ?? null;
      const contribution = greek === null ? null : greek * raw.signedQuantity * multiplier;
      signed[key] = contribution;
      if (contribution === null) {
        total[key] = null;
        missing.push(`${raw.id}: ${key}`);
      } else if (total[key] !== null) total[key] += contribution;
    }
    const spot = raw.assetClass === 'STOCK' ? price : (raw.underlyingSpot ?? null);
    if (spot === null || signed.delta === null) {
      dollarDeltaKnown = false;
      if (spot === null) missing.push(`${raw.id}: underlyingSpot`);
    } else netDollarDelta += signed.delta * spot;
    return {
      id: raw.id,
      symbol: raw.symbol,
      sector,
      assetClass: raw.assetClass,
      signedQuantity: raw.signedQuantity,
      multiplier,
      marketValue: value,
      greeks: signed,
    };
  });
  return {
    currency: input.currency,
    cash: input.cash,
    netMarketValue: valuationKnown ? netValue : null,
    equity: valuationKnown ? input.cash + netValue : null,
    grossMarketValue: valuationKnown ? grossValue : null,
    netDollarDelta: dollarDeltaKnown ? netDollarDelta : null,
    greeksByUnderlying: bySymbol,
    sectorGrossWeights:
      valuationKnown && grossValue > 0
        ? Object.fromEntries(
            Object.entries(bySector).map(([key, value]) => [key, value / grossValue]),
          )
        : null,
    rows,
    missing,
    complete: missing.length === 0 && dollarDeltaKnown,
    units: {
      greeks:
        'Signed contracts × verified multiplier × per-unit option Greeks, grouped by underlying',
      netDollarDelta: 'currency exposure for a 100% relative underlying move; first-order only',
      sectorGrossWeights: 'fraction of gross absolute marked position value, excludes cash',
    },
    calculationVersion: 'quant-1.0.0',
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type PortfolioRiskReport = {
  currency: string;
  cash: number;
  netMarketValue: number | null;
  equity: number | null;
  grossMarketValue: number | null;
  netDollarDelta: number | null;
  greeksByUnderlying: Record<string, SignedGreeks>;
  sectorGrossWeights: { [k: string]: number } | null;
  rows: {
    id: string;
    symbol: string;
    sector: string;
    assetClass: 'STOCK' | 'OPTION';
    signedQuantity: number;
    multiplier: number;
    marketValue: number | null;
    greeks: SignedGreeks;
  }[];
  missing: string[];
  complete: boolean;
  units: { greeks: string; netDollarDelta: string; sectorGrossWeights: string };
  calculationVersion: string;
};
