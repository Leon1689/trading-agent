export interface ConsolidationSnapshot {
  id: string;
  accountId: string;
  source: string | null;
  mode?: string;
  environment?: string;
  asOf: string | null;
  missing?: readonly string[];
}

/** A wall-clock string without an explicit offset is not a comparable source instant. */
export function snapshotInstant(value: string | null): number | null {
  if (
    !value ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      value,
    )
  )
    return null;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  const time = Date.parse(value);
  return days !== undefined && day > 0 && day <= days && Number.isFinite(time) ? time : null;
}

/** Source transport mode is not an execution environment and never grants trading authority. */
export function snapshotEnvironment(value: ConsolidationSnapshot): string {
  if (value.environment !== undefined)
    return ['PAPER', 'LIVE', 'LOCAL_SIM'].includes(value.environment)
      ? value.environment
      : 'UNKNOWN';
  if (['PAPER', 'LIVE', 'LOCAL_SIM'].includes(value.mode ?? '')) return value.mode!;
  return 'UNKNOWN';
}

export function assessSnapshotConsolidation(
  values: readonly ConsolidationSnapshot[],
  origin: 'SNAPSHOT' | 'STATEMENT' = 'SNAPSHOT',
): SnapshotConsolidationAssessment {
  const reasons = new Set<string>();
  const modes = new Set<string>();
  const environments = new Set<string>();
  const instants = new Set<number>();
  const ids = new Set<string>();
  const accounts = new Set<string>();
  if (!values.length) reasons.add('NO_SNAPSHOTS');
  for (const value of values) {
    if (ids.has(value.id)) reasons.add('REUSED_SNAPSHOT_ID');
    if (accounts.has(value.accountId)) reasons.add('DUPLICATE_ACCOUNT');
    ids.add(value.id);
    accounts.add(value.accountId);
    if (!value.source?.trim()) reasons.add('UNKNOWN_SOURCE');
    const mode = value.mode ?? 'UNKNOWN';
    if (
      origin === 'STATEMENT'
        ? mode !== 'STATEMENT'
        : !['live', 'synthetic', 'PAPER', 'LIVE', 'LOCAL_SIM'].includes(mode)
    )
      reasons.add('UNKNOWN_SOURCE_MODE');
    modes.add(mode);
    if (
      ['PAPER', 'LIVE', 'LOCAL_SIM'].includes(mode) &&
      value.environment !== undefined &&
      value.environment !== mode
    )
      reasons.add('ENVIRONMENT_CONFLICT');
    environments.add(snapshotEnvironment(value));
    const time = snapshotInstant(value.asOf);
    if (time === null) reasons.add('UNKNOWN_SNAPSHOT_TIME');
    else instants.add(time);
    if (value.missing?.length) reasons.add('INCOMPLETE_SOURCE');
  }
  if (modes.size > 1) reasons.add('MIXED_SOURCE_MODES');
  if (values.length > 1 && environments.has('UNKNOWN')) reasons.add('UNKNOWN_ENVIRONMENT');
  if (environments.size > 1) reasons.add('MIXED_ENVIRONMENTS');
  if (instants.size > 1) reasons.add('MISALIGNED_SNAPSHOT_TIMES');
  return {
    compatible: reasons.size === 0,
    reasons: [...reasons],
    mode: modes.size === 1 ? [...modes][0]! : 'MIXED',
    environment: environments.size === 1 ? [...environments][0]! : 'MIXED',
    commonAsOf:
      instants.size === 1 && !reasons.has('UNKNOWN_SNAPSHOT_TIME')
        ? new Date([...instants][0]!).toISOString()
        : null,
    valuationBasis: 'REPORTED_CASH_PLUS_POSITIONS' as const,
    crossCurrencyTotal: null,
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type SnapshotConsolidationAssessment = {
  compatible: boolean;
  reasons: string[];
  mode: string;
  environment: string;
  commonAsOf: string | null;
  valuationBasis: 'REPORTED_CASH_PLUS_POSITIONS';
  crossCurrencyTotal: null;
};
