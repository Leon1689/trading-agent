import type { AccountRiskInput } from '../../contracts/src/account-risk.ts';
import { WheelDeltaObservationSchema } from '../../contracts/src/wheel-delta.ts';
import { accountRisk } from '../../domain/src/account-risk.ts';
import type { RiskReport } from '../../domain/src/account-risk-types.ts';
import type { AssetComparison } from '../../domain/src/asset-valuation.ts';
import type { TaskAccountSnapshot } from '../../domain/src/trading-task-ports.ts';
import type { ObservedDelta } from '../../domain/src/wheel-delta.ts';
import { keyOf } from '../../domain/src/value-account.ts';
import { rows } from '../../domain/src/wheel-brief-values.ts';

export function includeAccountRisk(
  comparison: AssetComparison,
  current: TaskAccountSnapshot[],
  input: AccountRiskInput | undefined,
): AssetComparison & { risk?: RiskReport } {
  if (!input) return comparison;
  const observations = new Map<string, ObservedDelta>();
  if (comparison.provenance === 'FIXED_SNAPSHOTS_WITH_DECLARED_INPUTS') {
    for (const snapshot of current)
      for (const row of rows(snapshot.data.positions)) {
        if (!row.deltaObservation) continue;
        const observation = WheelDeltaObservationSchema.safeParse(row.deltaObservation);
        if (observation.success && observation.data.instrumentId === row.instrumentId)
          observations.set(keyOf(snapshot.id, observation.data.instrumentId), observation.data);
      }
  }
  return { ...comparison, risk: accountRisk(comparison, current, input, observations) };
}
