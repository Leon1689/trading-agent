/** Exact decimal basis points; no floating-point rounding of accepted source weights. */
export function researchWeightBasisPoints(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0 || value > 1) return null;
  const [mantissa = '', exponent = '0'] = String(value).toLowerCase().split('e');
  const [whole = '', fraction = ''] = mantissa.split('.');
  const power = fraction.length - Number(exponent);
  const digits = BigInt(whole + fraction);
  const numerator = power < 0 ? digits * 10n ** BigInt(-power) : digits;
  const denominator = power < 0 ? 1n : 10n ** BigInt(power);
  if ((numerator * 10000n) % denominator !== 0n) return null;
  return Number((numerator * 10000n) / denominator);
}
