export interface CandidateLiquidity {
  contract: string;
  bid: string | null;
  ask: string | null;
  openInterest: string | null;
}
interface ExactDecimal {
  units: bigint;
  scale: number;
}
/** Bounded exact source decimals. Unsupported precision is unknown, never rounded to zero. */
function exact(value: string): ExactDecimal | null {
  const match = value.match(/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i);
  if (!match) return null;
  const exponent = Number(match[4] ?? '0');
  const fraction = match[3] ?? '';
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 100 || fraction.length > 100)
    return null;
  let units = BigInt(`${match[1]}${match[2]}${fraction}`);
  let scale = fraction.length - exponent;
  if (scale < 0) {
    units *= 10n ** BigInt(-scale);
    scale = 0;
  }
  return { units, scale };
}
function spread(row: CandidateLiquidity): { numerator: bigint; denominator: bigint } | null {
  if (row.bid === null || row.ask === null) return null;
  const bid = exact(row.bid);
  const ask = exact(row.ask);
  if (!bid || !ask) return null;
  const scale = Math.max(bid.scale, ask.scale);
  const b = bid.units * 10n ** BigInt(scale - bid.scale);
  const a = ask.units * 10n ** BigInt(scale - ask.scale);
  if (b <= 0n || a <= 0n || a < b) return null;
  return { numerator: 2n * (a - b), denominator: a + b };
}
export function assessCandidateLiquidity(
  row: CandidateLiquidity,
  rules: { minOpenInterest: string; maxRelativeSpread: string },
): { reasons: string[]; relativeSpread: number | null } {
  const ratio = spread(row);
  const maximum = exact(rules.maxRelativeSpread);
  const reasons: string[] = [];
  if (!ratio)
    reasons.push(
      row.bid === null || row.ask === null
        ? 'QUOTE_MISSING'
        : 'QUOTE_INVALID_OR_PRECISION_UNSUPPORTED',
    );
  if (row.openInterest === null) reasons.push('OPEN_INTEREST_MISSING');
  else if (BigInt(row.openInterest) < BigInt(rules.minOpenInterest))
    reasons.push('OPEN_INTEREST_TOO_LOW');
  if (
    ratio &&
    maximum &&
    ratio.numerator * 10n ** BigInt(maximum.scale) > maximum.units * ratio.denominator
  )
    reasons.push('SPREAD_TOO_WIDE');
  if (!maximum) reasons.push('SPREAD_RULE_INVALID');
  return {
    reasons,
    relativeSpread: ratio
      ? Number((ratio.numerator * 1000000000000000n) / ratio.denominator) / 1e15
      : null,
  };
}
export function sameCandidateDecimal(a: string, b: string): boolean {
  const left = exact(a);
  const right = exact(b);
  return (
    left !== null &&
    right !== null &&
    left.units * 10n ** BigInt(right.scale) === right.units * 10n ** BigInt(left.scale)
  );
}
/** Exact ratio ordering; displayed floating-point spread is informational only. */
export function compareCandidateLiquidity(a: CandidateLiquidity, b: CandidateLiquidity): number {
  const left = spread(a);
  const right = spread(b);
  if (!left || !right) return 0;
  const difference = left.numerator * right.denominator - right.numerator * left.denominator;
  if (difference !== 0n) return difference < 0n ? -1 : 1;
  const interest = BigInt(a.openInterest ?? '0') - BigInt(b.openInterest ?? '0');
  if (interest !== 0n) return interest > 0n ? -1 : 1;
  return a.contract < b.contract ? -1 : a.contract > b.contract ? 1 : 0;
}
