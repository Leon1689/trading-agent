import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { FundingPorts } from '../../application/src/allocation-funding.ts';
import type { TrackingPorts } from '../../application/src/funding-decision.ts';
import { requireTracking } from '../../application/src/funding-decision.ts';
import type { TrackingRecord } from '../../contracts/src/funding-tracking.ts';
import { TrackingRecordSchema } from '../../contracts/src/funding-tracking.ts';
import { AllocationPlanSchema } from '../../contracts/src/strategy-allocation.ts';
import { createPaperSnapshotReader } from './execution-protection-adapter.ts';
import type { ProtectionSource } from './execution-protection-adapter.ts';
interface Store {
  db: DatabaseSync;
  transaction<T>(work: () => T): T;
  put(kind: string, id: string, body: object, revision: number): unknown;
  require(kind: string, id: string): unknown;
  append(value: object): unknown;
}
const headSchema = z.strictObject({
  id: z.string(),
  revision: z.number().int().positive().safe(),
  updatedAt: z.string(),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  accountId: z.string(),
});
const stored = z.strictObject({
  id: z.string(),
  revision: z.literal(1),
  updatedAt: z.string(),
  accountId: z.string(),
  value: TrackingRecordSchema,
});
const readMarker = z
  .strictObject({
    id: z.string(),
    revision: z.number().int().positive().safe(),
    updatedAt: z.string(),
    phase: z.enum(['PENDING', 'FAILED', 'RECEIVED']),
    snapshotId: z.string().min(1).nullable(),
    readRevision: z.number().int().nonnegative().safe(),
  })
  .refine((v) => (v.phase === 'RECEIVED') === (v.snapshotId !== null));
const keys = z.array(z.object({ id: z.string() }));
export function trackingAdapter(
  store: Store,
  ports: FundingPorts,
  executionAccounts: () => readonly string[],
  source?: ProtectionSource,
): TrackingPorts {
  const reader = createPaperSnapshotReader({ store, allowedAccounts: executionAccounts, source });
  function marker(id: string): z.infer<typeof readMarker> | null {
    if (!store.db.prepare("SELECT id FROM records WHERE kind='fundingRead' AND id=?").get(id))
      return null;
    const current = readMarker.safeParse(store.require('fundingRead', id));
    requireTracking(current.success && current.data.id === id, 'TRACKING_RECORD');
    return current.data;
  }
  function connection(): void {
    const pair = source?.connectionIdentity?.();
    if (!source?.allowFixture)
      requireTracking(
        pair?.length === 2 && pair[0] && pair[0] === pair[1],
        'BUDGET_PROTECTION_SOURCE',
      );
  }
  // Persist the pending attempt before I/O. A late response cannot clear a newer attempt.
  async function capture(id: string, signal: AbortSignal): Promise<string> {
    requireTracking(source?.capture, 'TRACKING_UNAVAILABLE', 403);
    signal.throwIfAborted();
    const { ticket, readRevision } = store.transaction(() => {
      connection();
      const readRevision = reader.readRevision(id);
      const old = marker(id)?.revision ?? 0;
      store.put('fundingRead', id, { phase: 'PENDING', snapshotId: null, readRevision }, old);
      return { ticket: old + 1, readRevision };
    });
    try {
      const snapshotId = await source.capture(id, signal);
      signal.throwIfAborted();
      return store.transaction(() => {
        connection();
        const evidence = reader.latest(id);
        requireTracking(
          marker(id)?.revision === ticket &&
            evidence &&
            evidence.snapshot.id === snapshotId &&
            evidence.readRevision === readRevision,
          'TRACKING_READ_CHANGED',
        );
        store.put('fundingRead', id, { phase: 'RECEIVED', readRevision, snapshotId }, ticket);
        return snapshotId;
      });
    } catch (error) {
      store.transaction(() => {
        if (marker(id)?.revision === ticket)
          store.put('fundingRead', id, { phase: 'FAILED', readRevision, snapshotId: null }, ticket);
      });
      signal.throwIfAborted();
      if (error instanceof Error && 'code' in error && error.code === 'TRACKING_READ_CHANGED')
        throw error;
      requireTracking(false, 'TRACKING_READ_FAILED');
    }
  }
  function history(accountId: string): TrackingRecord[] {
    const exists = store.db
      .prepare("SELECT id FROM records WHERE kind='fundingTracking' AND id=?")
      .get(accountId);
    const prefix = accountId + ':';
    const rows = keys.parse(
      store.db
        .prepare(
          "SELECT id FROM records WHERE kind='fundingDecision' AND (id GLOB ? OR json_extract(body,'$.accountId')=?) ORDER BY id DESC LIMIT 30",
        )
        .all(prefix + '*', accountId),
    );
    if (!exists) {
      requireTracking(!rows.length, 'TRACKING_RECORD');
      return [];
    }
    const head = headSchema.safeParse(store.require('fundingTracking', accountId));
    requireTracking(
      head.success &&
        head.data.id === accountId &&
        head.data.accountId === accountId &&
        rows.length === Math.min(head.data.revision, 30),
      'TRACKING_RECORD',
    );
    const records: TrackingRecord[] = [];
    let expected: string | null = head.data.hash;
    for (const { id } of rows) {
      const row = stored.safeParse(store.require('fundingDecision', id));
      requireTracking(
        row.success && row.data.id === id && row.data.accountId === accountId,
        'TRACKING_RECORD',
      );
      const value = row.data.value;
      const { hash, ...body } = value;
      requireTracking(
        value.accountId === accountId &&
          id === prefix + String(value.revision).padStart(16, '0') &&
          value.revision === head.data.revision - records.length &&
          value.configurationHash === ports.hash(value.decision.configuration) &&
          expected === hash &&
          hash === ports.hash(body),
        'TRACKING_RECORD',
      );
      records.push(value);
      expected = value.previousHash;
    }
    return records;
  }
  return {
    hash: ports.hash,
    transaction: ports.transaction,
    now: ports.now,
    ready: ports.ready,
    orders: ports.orders,
    allowed: ports.allowed,
    history,
    latest(accountId) {
      connection();
      const current = marker(accountId);
      requireTracking(current?.phase !== 'PENDING', 'TRACKING_READ_PENDING');
      requireTracking(current?.phase !== 'FAILED', 'TRACKING_READ_FAILED');
      const value = reader.latest(accountId);
      if (current)
        requireTracking(
          value &&
            current.snapshotId === value.snapshot.id &&
            current.readRevision === value.readRevision,
          'TRACKING_READ_CHANGED',
        );
      return value;
    },
    ...(source?.capture ? { capture } : {}),
    secret: () => randomBytes(32).toString('base64url'),
    planFor(accountId) {
      const ids = keys.parse(
        store.db
          .prepare(
            "SELECT id FROM records WHERE kind='strategyAllocation' AND json_extract(body,'$.accountId')=? LIMIT 2",
          )
          .all(accountId),
      );
      if (!ids[0]) return null;
      requireTracking(ids.length === 1, 'TRACKING_RECORD');
      const plan = ports.plan(ids[0].id);
      requireTracking(plan.accountId === accountId && plan.id === ids[0].id, 'TRACKING_RECORD');
      return plan;
    },
    apply(record, plan) {
      const { accountId, revision, hash, decision } = record;
      if (decision.planWillPause) {
        const body = AllocationPlanSchema.parse({
          ...plan,
          ...decision.configuration,
          revision: plan.revision + 1,
          state: 'PAUSED',
          pauseReason: 'CONFIGURATION_REQUIRES_REVIEW',
          snapshot: null,
          lastReportId: null,
          nextRunAt: null,
        });
        delete body.diagnostics;
        store.put('strategyAllocation', plan.id, body, plan.revision);
      }
      store.put(
        'fundingDecision',
        accountId + ':' + String(revision).padStart(16, '0'),
        { accountId, value: record },
        0,
      );
      store.put('fundingTracking', accountId, { accountId, hash }, revision - 1);
      store.append({
        operation: 'funding.tracking.reviewed',
        actor: 'human',
        accountId,
        planId: plan.id,
        planRevision: plan.revision,
        revision,
        action: decision.action,
        planPaused: decision.planWillPause,
        orderSubmitted: false,
        moneyTransferred: false,
      });
    },
  };
}
