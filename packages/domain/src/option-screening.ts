import { QuantError } from './quant-errors.ts';
interface OptionQuote {
  id: string;
  bid?: number | null;
  ask?: number | null;
  delta?: number | null;
  openInterest?: number | null;
  volume?: number | null;
  [metadata: string]: unknown;
}
interface ScreeningRules {
  minAbsDelta: number;
  maxAbsDelta: number;
  maxRelativeSpread: number;
  minOpenInterest: number;
  minVolume: number;
}
export interface OptionScreenInput {
  criteria: ScreeningRules;
  limit: number;
  candidates?: OptionQuote[] | null;
}
export function rankOptionsDomain(input: OptionScreenInput): OptionScreeningReport {
  const rules = input.criteria;
  if (rules.minAbsDelta > rules.maxAbsDelta) throw new QuantError('Delta interval is inverted');
  const accepted: (OptionQuote & { mid: number; relativeSpread: number; openInterest: number })[] =
    [];
  const rejected: { id: string; reasons: string[] }[] = [];
  const review: { id: string; missing: string[] }[] = [];
  const seen = new Map<string, OptionQuote>();
  for (const row of input.candidates ?? []) {
    if (seen.has(row.id)) {
      if (JSON.stringify(seen.get(row.id)) !== JSON.stringify(row))
        throw new QuantError('Conflicting option quotes share an ID', 'DUPLICATE_CONFLICT');
      continue;
    }
    seen.set(row.id, row);
    const { bid, ask, delta, openInterest, volume } = row;
    if (bid == null || ask == null || delta == null || openInterest == null || volume == null) {
      review.push({
        id: row.id,
        missing: ['bid', 'ask', 'delta', 'openInterest', 'volume'].filter(
          (key) => row[key] == null,
        ),
      });
      continue;
    }
    const mid = (bid + ask) / 2;
    const spread = mid > 0 ? (ask - bid) / mid : null;
    const reasons: string[] = [];
    if (ask < bid) reasons.push('CROSSED_QUOTE');
    if (mid <= 0) reasons.push('NO_POSITIVE_QUOTE');
    if (Math.abs(delta) < rules.minAbsDelta || Math.abs(delta) > rules.maxAbsDelta)
      reasons.push('DELTA_OUTSIDE_INTERVAL');
    if (spread !== null && spread > rules.maxRelativeSpread) reasons.push('SPREAD_TOO_WIDE');
    if (openInterest < rules.minOpenInterest) reasons.push('OPEN_INTEREST_TOO_LOW');
    if (volume < rules.minVolume) reasons.push('VOLUME_TOO_LOW');
    if (reasons.length) rejected.push({ id: row.id, reasons });
    else if (spread !== null) accepted.push({ ...row, mid, relativeSpread: spread, openInterest });
  }
  accepted.sort(
    (a, b) =>
      a.relativeSpread - b.relativeSpread ||
      b.openInterest - a.openInterest ||
      a.id.localeCompare(b.id),
  );
  return {
    ranked: accepted.slice(0, input.limit),
    eligibleCount: accepted.length,
    rejected,
    review,
    criteria: rules,
    ranking:
      'Narrowest relative spread, then highest open interest; not a return prediction or full Wheel decision',
    orderSubmissionEnabled: false,
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type OptionScreeningReport = {
  ranked: (OptionQuote & { mid: number; relativeSpread: number; openInterest: number })[];
  eligibleCount: number;
  rejected: { id: string; reasons: string[] }[];
  review: { id: string; missing: string[] }[];
  criteria: ScreeningRules;
  ranking: string;
  orderSubmissionEnabled: boolean;
};
