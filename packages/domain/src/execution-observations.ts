export type ExecutionSourceRow = Omit<Partial<ExecutionFacts>, 'executionId'> & {
  executionId?: unknown;
};
export interface ExecutionObservationSource {
  accountId: string;
  source?: string | null;
  mode?: string;
  inputAuthority?: string;
}

export interface ExecutionNamespace {
  provider: 'IBKR' | 'ROCKFLOW' | 'MOOMOO' | 'WEBULL' | 'OTHER';
  environment: 'PAPER' | 'LIVE' | 'LOCAL_SIM';
  namespace: string;
  confirmed: true;
}
export interface ExecutionIdentity extends ExecutionNamespace {
  authority: 'USER_DECLARED';
  accountId: string;
  source: string;
  sourceMode: string;
  inputAuthority: string;
  executionId: string;
}
export interface ExecutionFacts {
  executionId: string | null;
  accountId: string | null;
  orderRef: string | null;
  instrumentId: string | null;
  side: string | null;
  quantity: string | number | null;
  price: string | number | null;
  commission: string | number | null;
  netAmount: string | number | null;
  currency: string | null;
  asOf: string | null;
}
export interface ExecutionReference {
  snapshotId: string;
  snapshotRevision: number;
  rowIndex: number;
  firstReportId: string;
}
export interface ExecutionVariant {
  fingerprint: string;
  facts: ExecutionFacts;
  references: ExecutionReference[];
}
export interface ExecutionObservation {
  key: string;
  revision: number;
  identity: ExecutionIdentity;
  variants: ExecutionVariant[];
}
export interface ExecutionResolutionRecord {
  key: string;
  revision: number;
  observationRevision: number;
  action: 'SELECT' | 'REVOKE';
  selectedFingerprint: string | null;
  note: string;
  at: string;
  eventId: string;
  authority: 'HUMAN_DECLARED';
}
export interface ExecutionObservationItem extends ExecutionObservation {
  resolution?: ExecutionResolutionRecord;
  status: 'NEW' | 'REPEAT' | 'CONFLICT';
}
export interface ExecutionObservationReport {
  namespace: ExecutionNamespace;
  authority: 'USER_DECLARED';
  items: ExecutionObservationItem[];
  unresolved: { rowIndex: number; reason: string; facts: ExecutionFacts }[];
  summary: { uniqueKeys: number; conflicts: number; unresolved: number };
  posted: false;
}
export interface ExecutionObservationPorts {
  get(key: string): ExecutionObservation | null;
  save(value: ExecutionObservation, revision: number): ExecutionObservation;
  fingerprint(value: unknown): string;
  fail(code: string, message: string, status?: number): Error;
}

/** Exact projected facts, including unknowns. Formatting changes remain conservative conflicts. */
export function executionFacts(row: ExecutionSourceRow): ExecutionFacts {
  return {
    executionId: typeof row.executionId === 'string' ? row.executionId : null,
    accountId: row.accountId ?? null,
    orderRef: row.orderRef ?? null,
    instrumentId: row.instrumentId ?? null,
    side: row.side ?? null,
    quantity: row.quantity ?? null,
    price: row.price ?? null,
    commission: row.commission ?? null,
    netAmount: row.netAmount ?? null,
    currency: row.currency ?? null,
    asOf: row.asOf ?? null,
  };
}
export function executionIdentity(
  namespace: ExecutionNamespace,
  snapshot: ExecutionObservationSource,
  facts: ExecutionFacts,
): ExecutionIdentity | string {
  if (
    !facts.executionId ||
    facts.executionId.trim() !== facts.executionId ||
    facts.executionId.length > 160
  )
    return 'MISSING_OR_INVALID_ORIGINAL_EXECUTION_ID';
  if (facts.accountId !== snapshot.accountId) return 'ACCOUNT_MISMATCH';
  if (!snapshot.source || !snapshot.mode || !snapshot.inputAuthority)
    return 'SOURCE_IDENTITY_INCOMPLETE';
  if ((snapshot.mode === 'synthetic') !== (namespace.environment === 'LOCAL_SIM'))
    return 'SOURCE_ENVIRONMENT_MISMATCH';
  return {
    provider: namespace.provider,
    environment: namespace.environment,
    namespace: namespace.namespace,
    confirmed: true,
    authority: 'USER_DECLARED',
    accountId: snapshot.accountId,
    source: snapshot.source,
    sourceMode: snapshot.mode,
    inputAuthority: snapshot.inputAuthority,
    executionId: facts.executionId,
  };
}

/** Appends provenance without replacing a prior variant or assigning broker completeness. */
export function appendExecutionObservation(
  previous: ExecutionObservation | null,
  input: {
    key: string;
    identity: ExecutionIdentity;
    fingerprint: string;
    facts: ExecutionFacts;
    reference: ExecutionReference;
  },
): { value: ExecutionObservation; changed: boolean; newConflict: boolean } {
  const value: ExecutionObservation = previous
    ? structuredClone(previous)
    : { key: input.key, revision: 0, identity: input.identity, variants: [] };
  const variant = value.variants.find((row) => row.fingerprint === input.fingerprint);
  if (variant) {
    const repeated = variant.references.some(
      (ref) =>
        ref.snapshotId === input.reference.snapshotId &&
        ref.snapshotRevision === input.reference.snapshotRevision &&
        ref.rowIndex === input.reference.rowIndex,
    );
    if (repeated) return { value, changed: false, newConflict: false };
    variant.references.push(input.reference);
  } else {
    value.variants.push({
      fingerprint: input.fingerprint,
      facts: input.facts,
      references: [input.reference],
    });
  }
  return { value, changed: true, newConflict: !variant && value.variants.length > 1 };
}
