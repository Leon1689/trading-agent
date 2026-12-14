import { ExposureGroups, magnitude } from './exposure-groups.ts';
import { conversionRates, exact, fxKey } from './asset-valuation.ts';
import { keyOf, sourceTime } from './value-account.ts';
import { SCALE, fixed, rows } from './wheel-brief-values.ts';
import { deltaValue } from './account-risk-option.ts';
import type {
  RiskReport,
  RiskInput,
  RiskIssue,
  RiskContribution,
  RiskAdjustment,
  RiskGroup,
} from './account-risk-types.ts';
import type { AssetComparison, ValuedPosition } from './asset-valuation.ts';
import type { ObservedDelta } from './wheel-delta.ts';
import type { TaskAccountSnapshot } from './trading-task-ports.ts';

const maxContributions = 5000;
function baseUnits(raw: string): bigint {
  const [whole = '0', fraction = ''] = raw.replace(/^-/, '').split('.');
  return (raw.startsWith('-') ? -1n : 1n) * BigInt(whole + fraction.padEnd(20, '0'));
}
function amount(value: bigint): string {
  return exact(value, 28);
}
function adjust(targetWeight: string, gross: bigint, total: bigint): RiskAdjustment {
  const goal = total * fixed(targetWeight)!;
  const difference = goal - gross * SCALE;
  return {
    targetWeight,
    targetGross: exact(goal, 36),
    difference: exact(difference, 36),
    action: difference < 0n ? 'REDUCE' : difference > 0n ? 'REVIEW_INCREASE' : 'KEEP',
  };
}

/** Exposure is re-derived from the selected period, never from user-supplied account values or cash. */
export function accountRisk(
  comparison: AssetComparison,
  snapshots: readonly TaskAccountSnapshot[],
  assumptions: RiskInput,
  observations: ReadonlyMap<string, ObservedDelta>,
): RiskReport {
  const { baseCurrency, current } = comparison;
  const { asOf } = current;
  const at = sourceTime(asOf);
  const issues: RiskReport['issues'] = [];
  const problem = (
    code: RiskIssue,
    accountId: string | null = null,
    assetId: string | null = null,
  ): void => {
    issues.push({ code, accountId, assetId });
  };
  const empty: RiskReport = {
    basis: 'GROSS_UNDERLYING_DELTA_EQUIVALENT',
    baseCurrency,
    asOf,
    assumptions,
    complete: false,
    issues,
    totals: null,
    groups: [],
    proposal: assumptions.targets ? 'WITHHELD' : 'NOT_REQUESTED',
    tradingAuthority: false,
  };
  if (!current.totals || !asOf || at === null || comparison.issues.includes('EXTRA_INPUT')) {
    problem('INCOMPLETE_SNAPSHOT');
    return empty;
  }
  const funds = new Map(assumptions.funds.map((item) => [item.assetId, item]));
  const options = new Map(assumptions.options.map((item) => [item.assetId, item]));
  const targets = new Map(assumptions.targets?.map((item) => [item.underlyingId, item.weight]));
  const rates = conversionRates({
    baseCurrency,
    timeZone: comparison.timeZone,
    identities: [],
    fx: comparison.fx,
  });
  const classes = new Map(current.assets.map((row) => [row.assetId, row.assetClass]));
  const instruments = new Map(
    snapshots.map((snapshot) => [
      snapshot.id,
      new Map(rows(snapshot.data.positions).map((row) => [row.instrumentId, row])),
    ]),
  );
  const used = new Set<string>();
  const priceFacts = new Map<string, bigint>();
  const deltas = new Map<string, bigint>();
  const groups = new ExposureGroups<RiskContribution>();
  let gross = 0n;
  let net = 0n;
  let count = 0;
  const add = (value: bigint, detail: Omit<RiskContribution, 'signed'>): void => {
    gross += magnitude(value);
    net += value;
    groups.add(detail.underlyingId, detail.label, value, { ...detail, signed: amount(value) });
  };
  const equity = (id: string): boolean => !classes.has(id) || classes.get(id) === 'STOCK';
  const compatible = (row: ValuedPosition): boolean => {
    const value = fixed(row.marketValue);
    const quantity = fixed(row.quantity);
    if (value === null || quantity === null) return false;
    return value === 0n || (quantity !== 0n && value < 0n === quantity < 0n);
  };
  for (const { accountId, snapshotId, positions } of current.accounts) {
    for (const row of positions) {
      const { instrumentId, assetId, symbol } = row;
      const raw = instruments.get(snapshotId)?.get(instrumentId);
      if (!raw || !assetId || !row.identitySource || row.converted === null || !row.currency) {
        problem('MISSING_IDENTITY', accountId, assetId);
        continue;
      }
      const ref = { accountId, snapshotId, instrumentId, assetId };
      const missing = (code: RiskIssue): void => problem(code, accountId, assetId);
      if (!compatible(row)) {
        missing('VALUE_DIRECTION');
        continue;
      }
      if (row.assetClass === 'ETF') count += funds.get(assetId)?.components.length ?? 1;
      else count++;
      if (count > maxContributions) {
        problem('CAPACITY');
        return empty;
      }
      if (row.assetClass === 'STOCK') {
        add(baseUnits(row.converted) * SCALE, {
          ...ref,
          kind: 'STOCK',
          underlyingId: assetId,
          label: symbol ?? assetId,
          weight: '1',
          source: row.identitySource,
          asOf,
          option: null,
        });
      } else if (row.assetClass === 'ETF') {
        const fund = funds.get(assetId);
        if (!fund) {
          missing('MISSING_FUND');
          continue;
        }
        used.add(assetId);
        if (sourceTime(fund.asOf) !== at) {
          missing('FUND_TIME');
          continue;
        }
        const weight = fund.components.reduce((sum, item) => sum + fixed(item.weight)!, 0n);
        if (weight !== SCALE) {
          missing('FUND_COVERAGE');
          continue;
        }
        if (fund.components.some((item) => !equity(item.underlyingId))) {
          missing('UNSUPPORTED_COMPONENT');
          continue;
        }
        for (const item of fund.components) {
          add(baseUnits(row.converted) * fixed(item.weight)!, {
            ...ref,
            kind: 'ETF',
            underlyingId: item.underlyingId,
            label: item.label,
            weight: item.weight,
            source: fund.source,
            asOf: fund.asOf,
            option: null,
          });
        }
      } else if (row.assetClass === 'OPTION') {
        const quote = options.get(assetId);
        if (!quote) {
          missing('OPTION_INPUT');
          continue;
        }
        used.add(assetId);
        if (!equity(quote.underlyingId)) {
          missing('UNSUPPORTED_COMPONENT');
          continue;
        }
        const rate =
          row.currency === baseCurrency ? 10n ** 12n : rates.get(fxKey(row.currency, at));
        if (!rate) {
          missing('INCOMPLETE_SNAPSHOT');
          continue;
        }
        const leg = deltaValue(
          raw,
          quote,
          observations.get(keyOf(snapshotId, instrumentId)),
          rate,
          asOf,
          comparison.provenance === 'HUMAN_STATEMENTS_UNVERIFIED',
        );
        if ('issue' in leg) {
          missing(leg.issue);
          continue;
        }
        const priceId = keyOf(quote.underlyingId, quote.currency);
        const price = fixed(quote.price)!;
        const delta = fixed(leg.option.unitDelta)!;
        if (
          (priceFacts.get(priceId) ?? price) !== price ||
          (deltas.get(assetId) ?? delta) !== delta
        ) {
          missing('INCONSISTENT_RISK');
          continue;
        }
        priceFacts.set(priceId, price);
        deltas.set(assetId, delta);
        add(leg.amount, {
          ...ref,
          kind: 'OPTION',
          underlyingId: quote.underlyingId,
          label: quote.underlyingSymbol,
          weight: '1',
          source: quote.source,
          asOf: quote.asOf,
          option: leg.option,
        });
      } else missing('MISSING_IDENTITY');
    }
  }
  if (used.size !== funds.size + options.size) problem('EXTRA_EVIDENCE');
  if (!issues.length && !gross) problem('ZERO_EXPOSURE');
  const ordered = groups.ordered();
  if (
    assumptions.targets &&
    (targets.size !== ordered.length || ordered.some(([id]) => !targets.has(id)))
  )
    problem('TARGET_UNIVERSE');
  const complete = !issues.length;
  const shock = fixed(assumptions.shockFraction)!;
  const limit = fixed(assumptions.maxGrossWeight)!;
  const result = ordered.map(([underlyingId, bucket]): RiskGroup => ({
    underlyingId,
    labels: [...bucket.labels].sort(),
    gross: amount(bucket.gross),
    net: amount(bucket.signed),
    duplicate: bucket.contributions.filter((row) => row.signed !== '0').length > 1,
    offsetting: bucket.gross > magnitude(bucket.signed),
    grossWeight: complete ? exact((bucket.gross * 10n ** 12n) / gross, 12) : null,
    aboveLimit: complete ? bucket.gross * SCALE > gross * limit : null,
    shockChange: complete ? exact(bucket.signed * shock, 36) : null,
    adjustment:
      complete && targets.has(underlyingId)
        ? adjust(targets.get(underlyingId)!, bucket.gross, gross)
        : null,
    contributions: bucket.contributions,
  }));
  return {
    ...empty,
    complete,
    groups: result,
    totals: complete
      ? { gross: amount(gross), net: amount(net), shockChange: exact(net * shock, 36) }
      : null,
    proposal: complete && assumptions.targets ? 'RESEARCH_ONLY' : empty.proposal,
  };
}
