import type { ExecutionObservationItem, ExecutionVariant } from './execution-observations.ts';
import type { BrokerComparisonExecution } from './reconciliation.ts';

export function selectedExecutionVariant(item: ExecutionObservationItem): ExecutionVariant | null {
  const resolution = item.resolution;
  if (
    !resolution ||
    resolution.key !== item.key ||
    resolution.action !== 'SELECT' ||
    resolution.observationRevision !== item.revision
  )
    return null;
  return (
    item.variants.find((variant) => variant.fingerprint === resolution.selectedFingerprint) ?? null
  );
}

/** Explicit human selection is a report projection. Immutable source rows are never changed. */
export function applyExecutionSelections(
  rows: BrokerComparisonExecution[] | null,
  items: ExecutionObservationItem[],
): {
  rows: BrokerComparisonExecution[] | null;
  decisions: { executionId: string; revision: number; fingerprint: string }[];
} {
  if (rows === null) return { rows: null, decisions: [] };
  const decisions = new Map<
    string,
    { executionId: string; revision: number; fingerprint: string }
  >();
  const projected = rows.map((row) => {
    const matches = items.filter(
      (item) =>
        item.identity.executionId === row.executionId && item.identity.accountId === row.accountId,
    );
    if (matches.length !== 1) return row;
    const item = matches[0];
    if (!item) return row;
    const variant = selectedExecutionVariant(item);
    if (!variant || !item.resolution) return row;
    decisions.set(item.key, {
      executionId: item.identity.executionId,
      revision: item.resolution.revision,
      fingerprint: variant.fingerprint,
    });
    return { ...variant.facts };
  });
  return { rows: projected, decisions: [...decisions.values()] };
}
