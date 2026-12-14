/** Wire consistency checks, independent of the financial calculation pipeline.
 * Compare scaled integers to rounding bounds. Never infer missing inputs. */
function units(raw: string | null | undefined): bigint | null {
  if (!raw || !/^-?\d{1,33}(?:\.\d{1,24})?$/.test(raw)) return null;
  const [whole, part = ''] = raw.split('.');
  return BigInt(whole + part.padEnd(24, '0'));
}

export function cashDifferenceMatches(
  operating: string | null | undefined,
  spent: string | null | undefined,
  observed: string | null,
): boolean {
  const first = units(operating);
  const second = units(spent);
  if (first === null || second === null || second < 0n) return observed === null;
  const actual = units(observed);
  return actual !== null && actual + second === first;
}

export function sixPlaceRatioMatches(
  numerator: string | null | undefined,
  denominator: string | null | undefined,
  observed: string | null,
): boolean {
  const n = units(numerator);
  const d = units(denominator);
  if (n === null || d === null || d <= 0n || !observed || !/^-?\d{1,68}\.\d{6}$/.test(observed))
    return false;
  const signed = BigInt(observed.replace('.', ''));
  if (observed.startsWith('-') !== (n < 0n && signed !== 0n)) return false;
  const magnitude = signed < 0n ? -signed : signed;
  const twice = (n < 0n ? -n : n) * 2000000n;
  return (magnitude * 2n - 1n) * d <= twice && twice < (magnitude * 2n + 1n) * d;
}
