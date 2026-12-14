import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ExecutionObservationSchema } from '../../contracts/src/execution-observations.ts';
import type { ExecutionObservation } from '../../domain/src/execution-observations.ts';
import type { ReconciliationErrorFactory } from '../../domain/src/reconciliation.ts';

/** Shared read-only validation of the immutable facts behind the observation head. */
export function readExecutionObservation(
  store: { get(kind: string, id: string): unknown },
  key: string,
  fail: ReconciliationErrorFactory,
): ExecutionObservation | null {
  const fingerprint = (value: unknown): string =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code: string): T => {
    const result = schema.safeParse(value);
    if (!result.success) throw fail(code, '成交证据结构无效，请保留原始记录并核对。', 409);
    return result.data;
  };

  const stored = store.get('executionObservation', key);
  if (!stored) return null;
  const envelope = parse(
    z.object({
      id: z.string(),
      revision: z.number().int().positive(),
      key: z.string(),
      identity: z.unknown(),
      variants: z.unknown(),
    }),
    stored,
    'EXECUTION_OBSERVATION_CORRUPT',
  );
  if (envelope.id !== key || envelope.key !== key)
    throw fail('EXECUTION_OBSERVATION_CORRUPT', '成交身份记录不一致。', 409);
  const entry = parse(
    ExecutionObservationSchema,
    {
      key,
      revision: envelope.revision,
      identity: envelope.identity,
      variants: envelope.variants,
    },
    'EXECUTION_OBSERVATION_CORRUPT',
  );
  if (
    fingerprint(entry.identity) !== key ||
    new Set(entry.variants.map((v) => v.fingerprint)).size !== entry.variants.length ||
    entry.variants.some(
      (v) =>
        fingerprint(v.facts) !== v.fingerprint ||
        v.facts.accountId !== entry.identity.accountId ||
        v.facts.executionId !== entry.identity.executionId ||
        new Set(
          v.references.map((ref) =>
            JSON.stringify([ref.snapshotId, ref.snapshotRevision, ref.rowIndex]),
          ),
        ).size !== v.references.length,
    )
  )
    throw fail('EXECUTION_OBSERVATION_CORRUPT', '成交证据摘要不一致。', 409);
  return entry;
}
