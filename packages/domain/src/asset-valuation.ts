import { fixed as nativeUnits } from './wheel-brief-values.ts';
export { nativeUnits };
import { snapshotInstant } from './snapshot-consolidation.ts';
import type { TaskDocument } from './trading-task-ports.ts';

export type ComparisonIssue =
  | 'SNAPSHOT_SET'
  | 'TIME'
  | 'COVERAGE'
  | 'DUPLICATE_CUSTODY'
  | 'DUPLICATE_ROW'
  | 'CASH'
  | 'POSITION'
  | 'IDENTITY'
  | 'AMBIGUOUS_ASSET'
  | 'CONFLICT'
  | 'FX'
  | 'EXTRA_INPUT'
  | 'HISTORY';
export type AssetKind = 'STOCK' | 'ETF' | 'OPTION' | 'OTHER';
export type SecurityLink = {
  accountId: string;
  instrumentId: string;
  assetId: string;
  source: string;
};
export type SecurityReference = {
  instrumentId: string;
  assetId: string;
  source: string;
  asOf: string;
};
export type ConversionQuote = {
  from: string;
  to: string;
  rate: string;
  asOf: string;
  source: string;
};
export type ConvertedBalance = { cash: string; positions: string; assets: string };
export type ComparisonSettings = {
  baseCurrency: string;
  timeZone: string;
  previousSnapshots?: Record<string, string>;
  fx: ConversionQuote[];
  identities: SecurityLink[];
};
export type ValuedPosition = {
  instrumentId: string;
  symbol: string | null;
  currency: string | null;
  assetClass: AssetKind;
  quantity: string | null;
  marketValue: string | null;
  converted: string | null;
  assetId: string | null;
  identitySource: string | null;
  authority: 'SNAPSHOT' | 'DECLARED' | 'UNRESOLVED';
};
export type ValuedAccount = {
  accountId: string;
  snapshotId: string;
  custodyAccountId: string | null;
  source: string | null;
  asOf: string | null;
  receivedAt: string | null;
  cash: { currency: string | null; amount: string | null; converted: string | null }[];
  positions: ValuedPosition[];
  totals: ConvertedBalance | null;
  issues: ComparisonIssue[];
};
export type CombinedSecurity = {
  assetId: string;
  assetClass: AssetKind;
  quantity: string;
  converted: string;
  accounts: string[];
  symbols: string[];
};
export type ValuationPoint = {
  asOf: string | null;
  mode: string;
  environment: string;
  accounts: ValuedAccount[];
  issues: ComparisonIssue[];
  assets: CombinedSecurity[];
  totals: ConvertedBalance | null;
};
export type AssetComparison = {
  baseCurrency: string;
  timeZone: string;
  basis: 'REPORTED_CASH_PLUS_POSITIONS';
  provenance: 'FIXED_SNAPSHOTS_WITH_DECLARED_INPUTS' | 'HUMAN_STATEMENTS_UNVERIFIED';
  fx: ConversionQuote[];
  current: ValuationPoint;
  previous: ValuationPoint | null;
  change: {
    kind: 'DAY' | 'INTERVAL';
    amounts: ConvertedBalance;
    assets: { assetId: string; converted: string }[];
  } | null;
  issues: ComparisonIssue[];
  complete: boolean;
  includesCashFlows: true;
  tradingAuthority: false;
};

/** Native amounts and quantities keep eight places. FX keeps twelve. All converted sums use twenty. */
export function exact(value: bigint, precision = 20): string {
  const digits = (value < 0n ? -value : value).toString().padStart(precision + 1, '0');
  const fraction = digits.slice(-precision).replace(/0+$/, '');
  return (value < 0n ? '-' : '') + digits.slice(0, -precision) + (fraction ? '.' + fraction : '');
}
export function balance(cash: bigint, positions: bigint): ConvertedBalance {
  return { cash: exact(cash), positions: exact(positions), assets: exact(cash + positions) };
}
export function fxKey(code: string, time: number | null): string {
  return JSON.stringify([code, time]);
}
export function conversionRates(settings: ComparisonSettings): ReadonlyMap<string, bigint> {
  const rates = new Map<string, bigint>();
  for (const quote of settings.fx) {
    if (
      !/^(?:0|[1-9]\d{0,13})(?:\.\d{1,12})?$/.test(quote.rate) ||
      snapshotInstant(quote.asOf) === null
    )
      throw new Error('INVALID_CONVERSION_RATE');
    const [whole = '0', fraction = ''] = quote.rate.split('.');
    const key = fxKey(quote.from, snapshotInstant(quote.asOf));
    const amount = BigInt(whole + fraction.padEnd(12, '0'));
    if (
      rates.has(key) ||
      amount <= 0n ||
      quote.from === quote.to ||
      quote.to !== settings.baseCurrency
    )
      throw new Error('INVALID_CONVERSION_RATE');
    rates.set(key, amount);
  }
  return rates;
}

export function assetKind(row: TaskDocument): AssetKind {
  switch (row.assetClass) {
    case 'STK':
    case 'STOCK':
      return 'STOCK';
    case 'ETF':
      return 'ETF';
    case 'OPT':
    case 'OPTION':
      return 'OPTION';
    default:
      return 'OTHER';
  }
}
/** A ticker is not a global identity. Options additionally require matching contract economics. */
export function assetSignature(row: TaskDocument, origin: 'SNAPSHOT' | 'STATEMENT'): string | null {
  const kind = assetKind(row);
  if (kind === 'OTHER') return null;
  if (kind !== 'OPTION') return kind;
  const strike = nativeUnits(row.strike);
  const multiplier = nativeUnits(row.multiplier);
  const right =
    row.right === 'C' || row.right === 'CALL'
      ? 'CALL'
      : row.right === 'P' || row.right === 'PUT'
        ? 'PUT'
        : null;
  const date = row.expiration ?? row.expiry;
  const expiry =
    typeof date === 'string' ? date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : null;
  if (
    !right ||
    !expiry ||
    !/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
    snapshotInstant(expiry + 'T00:00:00Z') === null ||
    !strike ||
    strike <= 0n ||
    !multiplier ||
    multiplier <= 0n ||
    multiplier % 100000000n !== 0n ||
    (row.adjusted !== undefined && row.adjusted !== false) ||
    (origin === 'SNAPSHOT' && row.standardDeliverableVerified !== true) ||
    nativeUnits(row.deliverableShares) !== multiplier ||
    typeof row.underlyingSymbol !== 'string' ||
    !row.underlyingSymbol.trim()
  )
    return null;
  return JSON.stringify([
    kind,
    row.underlyingSymbol,
    row.currency,
    right,
    strike.toString(),
    multiplier.toString(),
    expiry,
  ]);
}

export function changeInterval(
  previous: string,
  current: string,
  timeZone: string,
): 'DAY' | 'INTERVAL' {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
  });
  const local = (stamp: string): number => {
    const p = Object.fromEntries(
      formatter.formatToParts(Date.parse(stamp)).map(({ type, value }) => [type, Number(value)]),
    );
    return Date.UTC(
      p.year!,
      p.month! - 1,
      p.day!,
      p.hour!,
      p.minute!,
      p.second!,
      p.fractionalSecond!,
    );
  };
  return local(current) - local(previous) === 86400000 ? 'DAY' : 'INTERVAL';
}
