interface Fact {
  id: string;
  value: string | null;
  tag: string | null;
}
interface Scenario {
  marketCap: string;
  currency: string;
  asOf: string;
}
type Missing =
  | 'MISSING'
  | 'NON_POSITIVE_DENOMINATOR'
  | 'NO_VALUATION'
  | 'CURRENCY_MISMATCH'
  | 'VALUATION_TIME'
  | 'NOT_ANNUAL';
type Measure = { value: string | null; status: 'AVAILABLE' | Missing };
type Flag =
  | 'LOSS'
  | 'OPERATING_LOSS'
  | 'NEGATIVE_CASH_FLOW'
  | 'CASH_BELOW_EARNINGS'
  | 'CURRENT_COVERAGE_BELOW_ONE'
  | 'NON_POSITIVE_EQUITY'
  | 'NEGATIVE_FREE_CASH_FLOW'
  | 'FACTS_INCOMPLETE'
  | 'MULTIPLE_FILINGS'
  | 'REVIEW_ORIGINAL'
  | 'VALUATION_UNVERIFIED'
  | 'PRODUCTIVE_ASSET_BASIS'
  | 'INVALID_OUTFLOW';
type RatioId =
  | 'operatingMargin'
  | 'netMargin'
  | 'cashMargin'
  | 'cashConversion'
  | 'currentRatio'
  | 'liabilitiesToAssets'
  | 'priceEarnings'
  | 'priceBook'
  | 'priceSales';
const SCALE = 10n ** 24n;
function scaled(text: string): bigint {
  if (!/^-?\d{1,32}(?:\.\d{1,24})?$/.test(text)) throw Error('Out-of-range filing decimal');
  const [integer = '0', fraction = ''] = text.replace(/^-/, '').split('.');
  return (
    (text.startsWith('-') ? -1n : 1n) * (BigInt(integer) * SCALE + BigInt(fraction.padEnd(24, '0')))
  );
}
function format(value: bigint): string {
  const n = value < 0n ? -value : value;
  const fraction = String(n % SCALE)
    .padStart(24, '0')
    .replace(/0+$/, '');
  return (value < 0n ? '-' : '') + String(n / SCALE) + (fraction ? '.' + fraction : '');
}
function fraction(n: bigint | undefined, d: bigint | undefined): Measure {
  if (n === undefined || d === undefined) return { value: null, status: 'MISSING' };
  if (d <= 0n) return { value: null, status: 'NON_POSITIVE_DENOMINATOR' };
  const q = ((n < 0n ? -n : n) * 1000000n + d / 2n) / d;
  return {
    value:
      (n < 0n && q !== 0n ? '-' : '') +
      String(q / 1000000n) +
      '.' +
      String(q % 1000000n).padStart(6, '0'),
    status: 'AVAILABLE',
  };
}
/** No inferred statement values. All derived fractions round once at six places. */
export function filingMeasures(
  facts: readonly Fact[],
  input: {
    currency: string;
    annual: boolean;
    acceptedAt: string;
    now: number;
    multiple: boolean;
    valuation?: Scenario | undefined;
  },
): { ratios: (Measure & { id: RatioId })[]; freeCashFlow: string | null; findings: Flag[] } {
  const map = new Map(
    facts.flatMap((r) => (r.value === null ? [] : [[r.id, scaled(r.value)] as const])),
  );
  const get = (key: string): bigint | undefined => map.get(key);
  const income = get('netIncome');
  const cash = get('operatingCashFlow');
  const capex = get('capex');
  const assets = get('currentAssets');
  const due = get('currentLiabilities');
  const findings: Flag[] = [];
  if (facts.some((x) => x.value === null)) findings.push('FACTS_INCOMPLETE');
  if (input.multiple) findings.push('MULTIPLE_FILINGS');
  if (income !== undefined && income < 0n) findings.push('LOSS');
  if ((get('operatingIncome') ?? 0n) < 0n) findings.push('OPERATING_LOSS');
  if (cash !== undefined && cash < 0n) findings.push('NEGATIVE_CASH_FLOW');
  if (cash !== undefined && income !== undefined && income > 0n && cash < income)
    findings.push('CASH_BELOW_EARNINGS');
  if (assets !== undefined && due !== undefined && due > 0n && assets < due)
    findings.push('CURRENT_COVERAGE_BELOW_ONE');
  if ((get('equity') ?? 1n) <= 0n) findings.push('NON_POSITIVE_EQUITY');
  if (facts.some((x) => x.tag === 'PaymentsToAcquireProductiveAssets'))
    findings.push('PRODUCTIVE_ASSET_BASIS');
  if (capex !== undefined && capex < 0n) findings.push('INVALID_OUTFLOW');
  const free = cash !== undefined && capex !== undefined && capex >= 0n ? cash - capex : null;
  if (free !== null && free < 0n) findings.push('NEGATIVE_FREE_CASH_FLOW');
  const scenario = input.valuation;
  if (scenario) findings.push('VALUATION_UNVERIFIED');
  const valuation = (den: bigint | undefined): Measure => {
    if (!scenario) return { status: 'NO_VALUATION', value: null };
    if (!input.annual) return { status: 'NOT_ANNUAL', value: null };
    if (scenario.currency !== input.currency) return { status: 'CURRENCY_MISMATCH', value: null };
    const time = Date.parse(scenario.asOf);
    if (!Number.isFinite(time) || time < Date.parse(input.acceptedAt) || time > input.now)
      return { status: 'VALUATION_TIME', value: null };
    return fraction(scaled(scenario.marketCap), den);
  };
  const revenue = get('revenue');
  findings.push('REVIEW_ORIGINAL');
  return {
    ratios: [
      { id: 'operatingMargin', ...fraction(get('operatingIncome'), revenue) },
      { id: 'netMargin', ...fraction(income, revenue) },
      { id: 'cashMargin', ...fraction(cash, revenue) },
      { id: 'cashConversion', ...fraction(cash, income) },
      { id: 'currentRatio', ...fraction(assets, due) },
      { id: 'liabilitiesToAssets', ...fraction(get('totalLiabilities'), get('totalAssets')) },
      { id: 'priceEarnings', ...valuation(income) },
      { id: 'priceBook', ...valuation(get('equity')) },
      { id: 'priceSales', ...valuation(revenue) },
    ],
    freeCashFlow: free === null ? null : format(free),
    findings,
  };
}
