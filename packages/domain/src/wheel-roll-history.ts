import { executionFacts } from './execution-observations.ts';
import type { ExecutionObservationItem } from './execution-observations.ts';
import { selectedExecutionVariant } from './execution-resolution.ts';
import type { OrderRecord } from './order-state.ts';
import type { RollExecutionRow } from './wheel-roll-cash.ts';

export interface RollExecutionHistoryItem {
  executionId: string;
  status: 'NOT_REGISTERED' | 'CONSISTENT' | 'HUMAN_SELECTED' | 'UNRESOLVED';
  reason:
    | 'NO_REGISTERED_HISTORY'
    | 'MATCHING_REGISTERED_FACTS'
    | 'CURRENT_HUMAN_SELECTION'
    | 'AMBIGUOUS_NAMESPACE'
    | 'MISSING_FROM_SNAPSHOT'
    | 'UNREGISTERED_VARIANT'
    | 'CONFLICT_WITHOUT_CURRENT_SELECTION'
    | 'DIFFERENT_SELECTED_VARIANT';
  observations: {
    key: string;
    revision: number;
    namespace: string;
    variants: number;
    resolutionRevision: number | null;
    selectedFingerprint: string | null;
  }[];
}

/** Inspect registered history; never substitute another snapshot's facts or choose a version. */
export function rollExecutionHistory(
  order: OrderRecord,
  rows: readonly RollExecutionRow[] | null,
  observations: readonly ExecutionObservationItem[],
  fingerprint: (value: object) => string,
): RollExecutionHistoryItem[] {
  const refs = [order.clientOrderId, order.brokerOrderId].filter(Boolean);
  const belongs = (row: RollExecutionRow): boolean =>
    row.accountId === order.fields.accountId && !!row.orderRef && refs.includes(row.orderRef);
  const ids = new Set(
    (rows ?? []).filter(belongs).flatMap((row) => (row.executionId ? [row.executionId] : [])),
  );
  for (const observation of observations)
    if (observation.variants.some((variant) => belongs(variant.facts)))
      ids.add(observation.identity.executionId);
  return [...ids].map((executionId) => {
    const matches = observations.filter((item) => item.identity.executionId === executionId);
    const source = (rows ?? []).filter((row) => row.executionId === executionId);
    const item = matches[0];
    let status: RollExecutionHistoryItem['status'] = 'UNRESOLVED';
    let reason: RollExecutionHistoryItem['reason'];
    if (matches.length === 0) {
      status = 'NOT_REGISTERED';
      reason = 'NO_REGISTERED_HISTORY';
    } else if (matches.length > 1) reason = 'AMBIGUOUS_NAMESPACE';
    else if (!source.length) reason = 'MISSING_FROM_SNAPSHOT';
    else if (
      !item ||
      source.some(
        (row) =>
          !item.variants.some(
            (variant) => variant.fingerprint === fingerprint(executionFacts(row)),
          ),
      )
    )
      reason = 'UNREGISTERED_VARIANT';
    else if (item.variants.length === 1) {
      status = 'CONSISTENT';
      reason = 'MATCHING_REGISTERED_FACTS';
    } else {
      const selected = selectedExecutionVariant(item);
      if (!selected) reason = 'CONFLICT_WITHOUT_CURRENT_SELECTION';
      else if (source.some((row) => fingerprint(executionFacts(row)) !== selected.fingerprint))
        reason = 'DIFFERENT_SELECTED_VARIANT';
      else {
        status = 'HUMAN_SELECTED';
        reason = 'CURRENT_HUMAN_SELECTION';
      }
    }
    return {
      executionId,
      status,
      reason,
      observations: matches.map((entry) => ({
        key: entry.key,
        revision: entry.revision,
        namespace: `${entry.identity.provider}/${entry.identity.environment}/${entry.identity.namespace}`,
        variants: entry.variants.length,
        resolutionRevision: entry.resolution?.revision ?? null,
        selectedFingerprint: selectedExecutionVariant(entry)?.fingerprint ?? null,
      })),
    };
  });
}
