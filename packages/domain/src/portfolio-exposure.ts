import { ExposureGroups, magnitude as abs } from './exposure-groups.ts';
export interface ExposureIdentity {
  id: string;
  label: string;
}
export interface ExposureFx {
  from: string;
  to: string;
  rate: string;
  asOf: string;
  source: string;
}
export interface ExposureInput {
  baseCurrency: string;
  valuationAt: string;
  maxAgeSeconds: number;
  maxGrossWeight: string;
  inputSource: string;
  positions: {
    accountRef: string;
    positionRef: string;
    instrumentId: string;
    symbol: string;
    assetClass: 'STOCK' | 'ETF' | 'OPTION' | 'OTHER';
    currency: string;
    signedMarketValue: string | null;
    valuedAt: string | null;
    mapping: { source: string; asOf: string; underlying: ExposureIdentity } | null;
    composition: {
      basis: 'LONG_ONLY_EQUITY_NAV_WEIGHTS';
      source: string;
      asOf: string;
      components: (ExposureIdentity & { weight: string })[];
    } | null;
  }[];
  fx: ExposureFx[];
}
interface Contribution {
  accountRef: string;
  positionRef: string;
  instrumentId: string;
  symbol: string;
  signedBaseValue: string;
  grossBaseValue: string;
  weight: string;
  mappingSource: string;
  mappingAsOf: string;
}
export interface ExposureReport {
  schemaVersion: 1;
  provenance: 'INPUT_DECLARED_UNVERIFIED';
  baseCurrency: string;
  valuationAt: string;
  maxAgeSeconds: number;
  maxGrossWeight: string;
  inputSource: string;
  complete: boolean;
  grossConvertedValue: string;
  grossMappedValue: string;
  grossUnmappedValue: string;
  groups: {
    underlyingId: string;
    labels: string[];
    signedBaseValue: string;
    grossBaseValue: string;
    duplicateExposure: boolean;
    grossWeight: number | null;
    aboveLimit: boolean | null;
    contributions: Contribution[];
  }[];
  positions: {
    accountRef: string;
    positionRef: string;
    instrumentId: string;
    symbol: string;
    currency: string;
    signedMarketValue: string | null;
    valuedAt: string | null;
    signedBaseValue: string | null;
    fx: ExposureFx | null;
    reasons: string[];
  }[];
  orderSubmitted: false;
}
const weightScale = 100_000_000n;
const valueScale = 10n ** 28n;
function units(value: string, decimals: number): bigint {
  const negative = value.startsWith('-');
  const [whole = '0', fraction = ''] = (negative ? value.slice(1) : value).split('.');
  return (
    (negative ? -1n : 1n) *
    (BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0')))
  );
}
function display(value: bigint): string {
  const magnitude = abs(value);
  const fraction = (magnitude % valueScale).toString().padStart(28, '0').replace(/0+$/, '');
  return `${value < 0n ? '-' : ''}${magnitude / valueScale}${fraction ? '.' + fraction : ''}`;
}
/** Explicit input identity and one-level, unlevered equity NAV weights; never ticker inference. */
export function portfolioExposureDomain(input: ExposureInput): ExposureReport {
  const reference = Date.parse(input.valuationAt);
  const timely = (time: string | null): boolean =>
    time !== null &&
    Date.parse(time) <= reference &&
    reference - Date.parse(time) <= input.maxAgeSeconds * 1000;
  const mappingSignatures = new Map<string, string>();
  const conflictingInstruments = new Set<string>();
  for (const position of input.positions) {
    const signature = JSON.stringify([
      position.assetClass,
      position.mapping?.underlying.id ?? null,
      position.composition?.components
        .map((item) => [item.id, units(item.weight, 8).toString()])
        .sort() ?? null,
    ]);
    const previous = mappingSignatures.get(position.instrumentId);
    if (previous !== undefined && previous !== signature)
      conflictingInstruments.add(position.instrumentId);
    mappingSignatures.set(position.instrumentId, signature);
  }
  const seen = new Set<string>();
  const fx = new Map<string, ExposureFx>();
  for (const quote of input.fx) {
    if (
      quote.to !== input.baseCurrency ||
      quote.from === quote.to ||
      fx.has(quote.from) ||
      units(quote.rate, 12) <= 0n
    )
      throw new Error('EXPOSURE_FX_IDENTITY_OR_RATE');
    fx.set(quote.from, quote);
  }
  const groups = new ExposureGroups<Contribution>();
  let grossConverted = 0n;
  let grossMapped = 0n;
  let complete = true;
  const positions = input.positions.map((row) => {
    const key = JSON.stringify([row.accountRef, row.positionRef]);
    if (seen.has(key)) throw new Error('EXPOSURE_DUPLICATE_POSITION');
    seen.add(key);
    if (
      (row.mapping && row.assetClass !== 'STOCK') ||
      (row.composition && row.assetClass !== 'ETF')
    )
      throw new Error('EXPOSURE_MAPPING_ASSET_MISMATCH');
    const components = row.composition?.components ?? [];
    if (
      new Set(components.map((component) => component.id)).size !== components.length ||
      components.some((component) => units(component.weight, 8) <= 0n) ||
      components.reduce((sum, component) => sum + units(component.weight, 8), 0n) > weightScale
    )
      throw new Error('EXPOSURE_COMPOSITION_WEIGHTS');
    const reasons: string[] = [];
    const quote = row.currency === input.baseCurrency ? null : (fx.get(row.currency) ?? null);
    let converted: bigint | null = null;
    if (row.signedMarketValue === null) reasons.push('MARKET_VALUE_MISSING');
    if (!timely(row.valuedAt)) reasons.push('VALUATION_TIME_MISSING_STALE_OR_FUTURE');
    if (row.currency !== input.baseCurrency && !quote) reasons.push('FX_MISSING');
    if (quote && !timely(quote.asOf)) reasons.push('FX_TIME_STALE_OR_FUTURE');
    if (!reasons.length && row.signedMarketValue !== null) {
      const original = units(row.signedMarketValue, 8);
      converted = quote ? original * units(quote.rate, 12) * weightScale : original * 10n ** 20n;
      grossConverted += abs(converted);
    }
    let mapped: { id: string; label: string; weight: string; source: string; asOf: string }[] = [];
    if (conflictingInstruments.has(row.instrumentId)) {
      reasons.push('INSTRUMENT_MAPPING_CONFLICT');
    } else if (row.assetClass === 'STOCK' && row.mapping && timely(row.mapping.asOf)) {
      mapped = [
        {
          ...row.mapping.underlying,
          weight: '1',
          source: row.mapping.source,
          asOf: row.mapping.asOf,
        },
      ];
    } else if (row.assetClass === 'ETF' && row.composition && timely(row.composition.asOf)) {
      mapped = components.map((component) => ({
        ...component,
        source: row.composition!.source,
        asOf: row.composition!.asOf,
      }));
      if (components.reduce((sum, component) => sum + units(component.weight, 8), 0n) < weightScale)
        reasons.push('COMPOSITION_INCOMPLETE');
    } else
      reasons.push(
        row.assetClass === 'OPTION'
          ? 'OPTION_RISK_NOT_PREMIUM_VALUE'
          : row.assetClass === 'OTHER'
            ? 'ASSET_RISK_UNSUPPORTED'
            : 'MAPPING_MISSING_STALE_OR_FUTURE',
      );
    if (converted !== null)
      for (const component of mapped) {
        const value = (converted * units(component.weight, 8)) / weightScale;
        grossMapped += abs(value);
        groups.add(component.id, component.label, value, {
          accountRef: row.accountRef,
          positionRef: row.positionRef,
          instrumentId: row.instrumentId,
          symbol: row.symbol,
          signedBaseValue: display(value),
          grossBaseValue: display(abs(value)),
          weight: component.weight,
          mappingSource: component.source,
          mappingAsOf: component.asOf,
        });
      }
    if (reasons.length) complete = false;
    return {
      accountRef: row.accountRef,
      positionRef: row.positionRef,
      instrumentId: row.instrumentId,
      symbol: row.symbol,
      currency: row.currency,
      signedMarketValue: row.signedMarketValue,
      valuedAt: row.valuedAt,
      signedBaseValue: converted === null ? null : display(converted),
      fx: quote,
      reasons,
    };
  });
  return {
    schemaVersion: 1,
    provenance: 'INPUT_DECLARED_UNVERIFIED',
    baseCurrency: input.baseCurrency,
    valuationAt: input.valuationAt,
    maxAgeSeconds: input.maxAgeSeconds,
    maxGrossWeight: input.maxGrossWeight,
    inputSource: input.inputSource,
    complete,
    grossConvertedValue: display(grossConverted),
    grossMappedValue: display(grossMapped),
    grossUnmappedValue: display(grossConverted - grossMapped),
    groups: groups.ordered().map(([underlyingId, group]) => ({
      underlyingId,
      labels: [...group.labels].sort(),
      signedBaseValue: display(group.signed),
      grossBaseValue: display(group.gross),
      duplicateExposure:
        group.contributions.filter((item) => units(item.grossBaseValue, 28) > 0n).length > 1,
      grossWeight:
        complete && grossConverted > 0n
          ? Number((group.gross * 1_000_000_000_000n) / grossConverted) / 1e12
          : null,
      aboveLimit:
        complete && grossConverted > 0n
          ? group.gross * weightScale > grossConverted * units(input.maxGrossWeight, 8)
          : null,
      contributions: group.contributions,
    })),
    positions,
    orderSubmitted: false,
  };
}
