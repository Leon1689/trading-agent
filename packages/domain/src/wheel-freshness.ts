export interface WheelFreshnessInput {
  fresh?: boolean | null;
  asOf?: string | null;
  checkedAt?: string | null;
  maxAgeMs?: number | null;
}
export interface WheelFreshness {
  asOf: string | null;
  checkedAt: string | null;
  maxAgeMs: number | null;
  ageMs: number | null;
  status: 'PASS' | 'FAIL' | 'UNKNOWN';
}
/** Both instants and the age policy are supplied; there is no ambient clock or default TTL. */
export function wheelFreshness(input: WheelFreshnessInput): WheelFreshness {
  const asOf = input.asOf ?? null;
  const checkedAt = input.checkedAt ?? null;
  const source = asOf === null ? NaN : Date.parse(asOf);
  const clock = checkedAt === null ? NaN : Date.parse(checkedAt);
  const maxAgeMs =
    typeof input.maxAgeMs === 'number' && Number.isSafeInteger(input.maxAgeMs) && input.maxAgeMs > 0
      ? input.maxAgeMs
      : null;
  const ageMs =
    Number.isFinite(source) && Number.isFinite(clock) && clock >= source ? clock - source : null;
  const status =
    maxAgeMs === null || ageMs === null
      ? 'UNKNOWN'
      : ageMs > maxAgeMs
        ? 'FAIL'
        : input.fresh === true
          ? 'PASS'
          : 'UNKNOWN';
  return { asOf, checkedAt, maxAgeMs, ageMs, status };
}
