import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { FundingPorts } from '../../application/src/allocation-funding.ts';
import type { ExecutionProtectionService } from '../../application/src/execution-protection.ts';
import type { TrackingPorts, TrackingEvidence } from '../../application/src/funding-decision.ts';
import { requireTracking } from '../../application/src/funding-decision.ts';
import type { TrackingRecord } from '../../contracts/src/funding-tracking.ts';
import { TrackingRecordSchema } from '../../contracts/src/funding-tracking.ts';
import { AllocationPlanSchema } from '../../contracts/src/strategy-allocation.ts';
import { createPaperSnapshotReader, readProtectionState } from './execution-protection-adapter.ts';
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
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export type ReviewedRead = ExecutionProtectionService['reviewed'];
const readMarker = z
  .strictObject({
    id: z.string(),
    revision: z.number().int().positive().safe(),
    updatedAt: z.string(),
    phase: z.enum(['PENDING', 'FAILED', 'RECEIVED']),
    snapshotId: z.string().min(1).nullable(),
    readRevision: z.number().int().nonnegative().safe(),
    sourceKey: digest.optional(),
    selectionKey: digest.optional(),
    receivedAt: z.iso.datetime({ offset: true }).optional(),
    protectionRevision: z.number().int().positive().safe().optional(),
  })
  .refine(
    (v) =>
      !v.protectionRevision ||
      (v.phase === 'RECEIVED' && v.selectionKey && v.sourceKey && v.receivedAt),
  )
  .refine((v) => (v.phase === 'RECEIVED') === (v.snapshotId !== null));
const keys = z.array(z.object({ id: z.string() }));
export function trackingAdapter(
  store: Store,
  ports: FundingPorts,
  executionAccounts: () => readonly string[],
  source?: ProtectionSource,
  reviewed?: ReviewedRead,
): TrackingPorts {
  const reader = createPaperSnapshotReader({ store, allowedAccounts: executionAccounts, source });
  function marker(id: string): z.infer<typeof readMarker> | null {
    if (!store.db.prepare("SELECT id FROM records WHERE kind='fundingRead' AND id=?").get(id))
      return null;
    const current = readMarker.safeParse(store.require('fundingRead', id));
    requireTracking(current.success && current.data.id === id, 'TRACKING_RECORD');
    return current.data;
  }
  // A first or previously successful explicit read can use a checked sample.
  // Never turn a pending/failed attempt into a successful read via another workflow.
  function offer(id: string, selectionKey: string): TrackingEvidence | null {
    const current = marker(id);
    if (
      current &&
      (current.phase !== 'RECEIVED' ||
        current.selectionKey !== selectionKey ||
        !current.receivedAt ||
        !current.sourceKey)
    )
      return null;
    const proof = reviewed?.(id, selectionKey);
    if (
      !proof ||
      (current &&
        (proof.snapshotId === current.snapshotId ||
          proof.sourceKey !== current.sourceKey ||
          proof.readRevision !== current.readRevision))
    )
      return null;
    const next = reader.latest(id);
    if (
      !next ||
      next.snapshot.id !== proof.snapshotId ||
      next.sourceKey !== proof.sourceKey ||
      next.readRevision !== proof.readRevision ||
      !next.snapshot.receivedAt ||
      (current?.receivedAt && Date.parse(next.snapshot.receivedAt) < Date.parse(current.receivedAt))
    )
      return null;
    return { ...next, protection: proof };
  }
  // Persist the pending attempt before I/O. A late response cannot clear a newer attempt.
  async function capture(id: string, signal: AbortSignal, selectionKey: string): Promise<string> {
    requireTracking(reader.capture, 'TRACKING_UNAVAILABLE', 403);
    signal.throwIfAborted();
    const { ticket, readRevision } = store.transaction(() => {
      const readRevision = reader.readRevision(id);
      const old = marker(id)?.revision ?? 0;
      store.put('fundingRead', id, { phase: 'PENDING', snapshotId: null, readRevision }, old);
      return { ticket: old + 1, readRevision };
    });
    try {
      const snapshotId = await reader.capture(id, signal);
      signal.throwIfAborted();
      return store.transaction(() => {
        const evidence = reader.latest(id);
        requireTracking(
          marker(id)?.revision === ticket &&
            evidence &&
            evidence.snapshot.id === snapshotId &&
            evidence.readRevision === readRevision,
          'TRACKING_READ_CHANGED',
        );
        store.put(
          'fundingRead',
          id,
          {
            phase: 'RECEIVED',
            readRevision,
            snapshotId,
            selectionKey,
            sourceKey: evidence.sourceKey,
            receivedAt: evidence.snapshot.receivedAt,
          },
          ticket,
        );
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
    offer,
    adopt(accountId, selectionKey, snapshotId) {
      const current = marker(accountId);
      const next = offer(accountId, selectionKey);
      requireTracking(next?.protection && next.snapshot.id === snapshotId, 'TRACKING_READ_CHANGED');
      const protectionRevision = next.protection.revision;
      store.put(
        'fundingRead',
        accountId,
        {
          phase: 'RECEIVED',
          readRevision: next.readRevision,
          snapshotId,
          sourceKey: next.sourceKey,
          receivedAt: next.snapshot.receivedAt,
          selectionKey,
          protectionRevision,
        },
        current?.revision ?? 0,
      );
      store.append({
        operation: 'funding.tracking.aligned',
        actor: 'human',
        accountId,
        protectionRevision,
        orderSubmitted: false,
        moneyTransferred: false,
      });
    },
    latest(accountId, candidateId, selectionKey) {
      const current = marker(accountId);
      requireTracking(current?.phase !== 'PENDING', 'TRACKING_READ_PENDING');
      requireTracking(current?.phase !== 'FAILED', 'TRACKING_READ_FAILED');
      const value = reader.latest(accountId);
      if (!current && value) {
        // An active protection policy cannot implicitly enroll its latest
        // snapshot in tracking, even if this would be the first tracking read.
        const state = readProtectionState(store, accountId);
        requireTracking(!state || state.phase === 'DISABLED', 'TRACKING_READ_CHANGED');
      }
      if (current)
        requireTracking(
          value &&
            current.snapshotId === value.snapshot.id &&
            current.readRevision === value.readRevision &&
            (!current.sourceKey || current.sourceKey === value.sourceKey) &&
            (!current.receivedAt || current.receivedAt === value.snapshot.receivedAt),
          'TRACKING_READ_CHANGED',
        );
      if (current?.protectionRevision) {
        requireTracking(
          value && current.selectionKey && (!selectionKey || selectionKey === current.selectionKey),
          'TRACKING_READ_CHANGED',
        );
        const proof = reviewed?.(accountId, current.selectionKey, candidateId);
        requireTracking(
          proof &&
            proof.revision === current.protectionRevision &&
            proof.snapshotId === current.snapshotId &&
            proof.readRevision === value.readRevision &&
            proof.sourceKey === value.sourceKey,
          'TRACKING_READ_CHANGED',
        );
        return { ...value, protection: proof };
      }
      return value;
    },
    ...(reader.capture ? { capture } : {}),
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
