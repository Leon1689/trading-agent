import { assessSnapshotConsolidation } from './snapshot-consolidation.ts';
import { text } from './wheel-brief-values.ts';
import { balance, changeInterval, conversionRates, exact } from './asset-valuation.ts';
import type {
  AssetComparison,
  ComparisonIssue,
  ComparisonSettings,
  SecurityReference,
  ValuationPoint,
} from './asset-valuation.ts';
import type { TaskAccountSnapshot } from './trading-task-ports.ts';
import { keyOf, sourceTime, valueAccount } from './value-account.ts';
import type { ValuationContext, ValuationGroup } from './value-account.ts';

function custody(snapshot: TaskAccountSnapshot): string | null {
  const id = snapshot.data.custodyAccountId;
  if (id === undefined) return snapshot.accountId;
  return typeof id === 'string' && id === id.trim() ? text(id) : null;
}
export function repeatedCustody(values: readonly TaskAccountSnapshot[]): boolean {
  const ids = values.map(custody);
  return ids.includes(null) || new Set(ids).size !== values.length;
}
interface Period {
  view: ValuationPoint;
  groups: Map<string, ValuationGroup>;
  cash: bigint;
  positions: bigint;
}
function period(
  context: ValuationContext,
  values: readonly TaskAccountSnapshot[],
  expected: readonly string[],
): Period {
  const assessment = assessSnapshotConsolidation(values, context.origin);
  const issues = new Set<ComparisonIssue>();
  if (
    !assessment.compatible ||
    assessment.environment === 'UNKNOWN' ||
    values.length !== expected.length ||
    expected.some((id) => !values.some((row) => row.accountId === id))
  )
    issues.add('SNAPSHOT_SET');
  if (repeatedCustody(values)) issues.add('DUPLICATE_CUSTODY');
  if (!assessment.commonAsOf) issues.add('TIME');
  const groups = new Map<string, ValuationGroup>();
  let cash = 0n;
  let positions = 0n;
  const accounts = values.map((snapshot) => {
    const line = valueAccount(snapshot, context, groups);
    for (const issue of line.account.issues) issues.add(issue);
    cash += line.cash;
    positions += line.positions;
    return line.account;
  });
  const assets = issues.size
    ? []
    : [...groups].map(([assetId, group]) => ({
        assetId,
        assetClass: group.assetClass,
        quantity: exact(group.quantity, 8),
        converted: exact(group.converted),
        accounts: [...group.accounts].sort(),
        symbols: [...group.symbols].sort(),
      }));
  return {
    cash,
    positions,
    groups,
    view: {
      asOf: assessment.commonAsOf,
      mode: assessment.mode,
      environment: assessment.environment,
      accounts,
      assets,
      issues: [...issues],
      totals: issues.size ? null : balance(cash, positions),
    },
  };
}

function comparable(
  now: Period,
  then: Period,
  current: readonly TaskAccountSnapshot[],
  previous: readonly TaskAccountSnapshot[],
): boolean {
  const end = sourceTime(now.view.asOf);
  const start = sourceTime(then.view.asOf);
  if (
    !now.view.totals ||
    !then.view.totals ||
    end === null ||
    start === null ||
    end <= start ||
    now.view.mode !== then.view.mode ||
    now.view.environment !== then.view.environment
  )
    return false;
  if (
    current.some((item) => {
      const old = previous.find((row) => row.accountId === item.accountId);
      return (
        !old || custody(old) !== custody(item) || item.source !== old.source || old.id === item.id
      );
    })
  )
    return false;
  for (const [id, group] of now.groups) {
    const old = then.groups.get(id);
    if (old && group.signature !== old.signature) return false;
  }
  for (const line of now.view.accounts) {
    const old = then.view.accounts.find((row) => row.accountId === line.accountId);
    const instruments = new Map(old?.positions.map((row) => [row.instrumentId, row]));
    for (const row of line.positions) {
      const earlier = instruments.get(row.instrumentId);
      if (
        earlier &&
        (row.assetId !== earlier.assetId ||
          row.symbol !== earlier.symbol ||
          row.currency !== earlier.currency)
      )
        return false;
    }
  }
  return true;
}

export function compareAccounts(
  settings: ComparisonSettings,
  current: readonly TaskAccountSnapshot[],
  previous: readonly TaskAccountSnapshot[] | null,
  expected: readonly string[],
  now: number,
  references: ReadonlyMap<string, SecurityReference | null>,
  origin: 'SNAPSHOT' | 'STATEMENT' = 'SNAPSHOT',
): AssetComparison {
  const { baseCurrency, timeZone, fx, identities } = settings;
  const context: ValuationContext = {
    baseCurrency,
    now,
    origin,
    rates: conversionRates(settings),
    links: new Map(identities.map((row) => [keyOf(row.accountId, row.instrumentId), row])),
    references,
    usedRates: new Set(),
    usedLinks: new Set(),
  };
  const latest = period(context, current, expected);
  const earlier = previous ? period(context, previous, expected) : null;
  const issues = new Set([...latest.view.issues, ...(earlier?.view.issues ?? [])]);
  if (context.usedRates.size !== fx.length || context.usedLinks.size !== identities.length)
    issues.add('EXTRA_INPUT');
  let change: AssetComparison['change'] = null;
  if (earlier && previous) {
    if (!comparable(latest, earlier, current, previous)) issues.add('HISTORY');
    if (!issues.size) {
      const ids = new Set([...latest.groups.keys(), ...earlier.groups.keys()]);
      change = {
        kind: changeInterval(earlier.view.asOf!, latest.view.asOf!, timeZone),
        amounts: balance(latest.cash - earlier.cash, latest.positions - earlier.positions),
        assets: [...ids].map((assetId) => ({
          assetId,
          converted: exact(
            (latest.groups.get(assetId)?.converted ?? 0n) -
              (earlier.groups.get(assetId)?.converted ?? 0n),
          ),
        })),
      };
    }
  }
  return {
    basis: 'REPORTED_CASH_PLUS_POSITIONS',
    baseCurrency,
    timeZone,
    provenance:
      origin === 'STATEMENT'
        ? 'HUMAN_STATEMENTS_UNVERIFIED'
        : 'FIXED_SNAPSHOTS_WITH_DECLARED_INPUTS',
    fx,
    current: latest.view,
    previous: earlier?.view ?? null,
    change,
    issues: [...issues],
    complete: issues.size === 0,
    includesCashFlows: true,
    tradingAuthority: false,
  };
}
