import { LongOptionAuditSchema } from '../../contracts/src/long-options.ts';
import { LedgerOptionOpenAuditSchema } from '../../contracts/src/ledger-option-open.ts';
import { LedgerOptionCloseAuditSchema } from '../../contracts/src/ledger-option-close.ts';
import { LedgerCorrectionReversalAuditSchema } from '../../contracts/src/ledger-correction-reversal.ts';
import { LedgerCorrectionAuditSchema } from '../../contracts/src/ledger-correction.ts';
import { LedgerDeliveryAuditSchema } from '../../contracts/src/ledger-delivery.ts';
import { LedgerEventOriginSchema } from '../../contracts/src/ledger-event-origin.ts';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { createEventRepository } from './event-repository.ts';
import type { EventRepository } from '../../domain/src/events.ts';

const sourceSchema = z.object({
  sourceId: z.string().uuid(),
  startsAfterRevision: z.number().int().nonnegative(),
});
const eventSchema = z
  .object({
    schemaVersion: z.literal(1),
    eventId: z.string(),
    sourceId: z.string().uuid(),
    revision: z.number().int().positive(),
    createdAt: z.iso.datetime(),
    type: z.enum(['ledger.state.changed', 'ledger.proposal.created', 'ledger.proposal.confirmed']),
    entityId: z.string().min(1),
    origin: LedgerEventOriginSchema.optional(),
    payload: z
      .object({
        action: z.string(),
        revision: z.number().int().positive(),
        beforeHash: z.string().regex(/^[a-f0-9]{64}$/),
        afterHash: z.string().regex(/^[a-f0-9]{64}$/),
        requiresRefresh: z.literal(true),
        correction: LedgerCorrectionAuditSchema.optional(),
        correctionReversal: LedgerCorrectionReversalAuditSchema.optional(),
        delivery: LedgerDeliveryAuditSchema.optional(),
        optionClose: LedgerOptionCloseAuditSchema.optional(),
        longOption: LongOptionAuditSchema.optional(),
        optionOpen: LedgerOptionOpenAuditSchema.optional(),
      })
      .strict(),
  })
  .strict();

export interface LedgerEventSource {
  eventSource(): unknown;
  readEvents(query: { after: number; limit: number }): unknown;
}

/** A replayable projection across separate databases; the source ledger transaction is authoritative. */
export function createLedgerEventProjector(input: {
  database: DatabaseSync;
  source: LedgerEventSource;
  events?: EventRepository;
  now?: () => number;
}): {
  flush(limit?: number): {
    projected: number;
    sourceId: string;
    lastRevision: number;
    startsAfterRevision: number;
  };
} {
  const events =
    input.events ?? createEventRepository({ database: input.database, now: input.now });
  input.database.exec(`CREATE TABLE IF NOT EXISTS ledger_event_projection (
    source_id TEXT NOT NULL, source_revision INTEGER NOT NULL,
    source_event_id TEXT UNIQUE NOT NULL, destination_event_id TEXT NOT NULL,
    PRIMARY KEY(source_id, source_revision)
  );`);
  return {
    flush(limit = 100) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500)
        throw new Error('Invalid ledger projection limit.');
      const source = sourceSchema.parse(input.source.eventSource());
      const cursor = input.database
        .prepare(
          'SELECT MAX(source_revision) AS revision FROM ledger_event_projection WHERE source_id=?',
        )
        .get(source.sourceId);
      let lastRevision = Math.max(source.startsAfterRevision, Number(cursor?.revision ?? 0));
      if (!Number.isSafeInteger(lastRevision)) throw new Error('Invalid ledger projection cursor.');
      const page = z
        .array(eventSchema)
        .max(limit)
        .parse(input.source.readEvents({ after: lastRevision, limit }));
      let projected = 0;
      for (const row of page) {
        if (
          row.sourceId !== source.sourceId ||
          row.revision !== lastRevision + 1 ||
          row.payload.revision !== row.revision ||
          row.eventId !== `${source.sourceId}:${row.revision}`
        ) {
          throw new Error(
            'Ledger event source mismatch or revision gap; projection did not advance across missing facts.',
          );
        }
        events.transaction(() => {
          const existing = input.database
            .prepare(
              'SELECT source_event_id FROM ledger_event_projection WHERE source_id=? AND source_revision=?',
            )
            .get(source.sourceId, row.revision);
          if (existing) {
            if (existing.source_event_id !== row.eventId)
              throw new Error('Conflicting ledger source event.');
            return;
          }
          const destination = events.append({
            taskId: row.origin?.correlation.taskId ?? null,
            chatId: null,
            entityId: row.entityId,
            entityVersion: row.revision,
            correlationId: row.eventId,
            causationId: row.eventId,
            type: row.type,
            payload: {
              ...row.payload,
              sourceId: row.sourceId,
              sourceEventId: row.eventId,
              sourceCreatedAt: row.createdAt,
              projection: 'DURABLE_LEDGER_OUTBOX',
              ...(row.origin
                ? {
                    origin: row.origin,
                    ...(row.origin.correlation.traceId
                      ? { traceId: row.origin.correlation.traceId }
                      : {}),
                  }
                : {}),
            },
            requiredScopes:
              row.payload.delivery ||
              row.payload.optionClose ||
              row.payload.longOption ||
              row.payload.optionOpen ||
              row.origin?.accounts.length
                ? ['ledger', 'broker']
                : ['ledger'],
          });
          input.database
            .prepare('INSERT INTO ledger_event_projection VALUES(?,?,?,?)')
            .run(source.sourceId, row.revision, row.eventId, destination.eventId);
          projected++;
        });
        lastRevision = row.revision;
      }
      return {
        projected,
        sourceId: source.sourceId,
        lastRevision,
        startsAfterRevision: source.startsAfterRevision,
      };
    },
  };
}
