import { requireSynchronousCallback, requireSynchronousResult } from './synchronous-transaction.ts';
import { parseWireJson } from '../../contracts/src/wire-json.ts';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import {
  BusinessEventInputSchema,
  BusinessEventSchema,
  EventQuerySchema,
} from '../../contracts/src/events.ts';
import type {
  BusinessEvent,
  BusinessEventInput,
  EventQuery,
  EventPage,
  EventRepository,
} from '../../domain/src/events.ts';

/** One durable cursor for chat observation and transactional business facts. No broker capabilities. */
export function createEventRepository({
  database,
  now = Date.now,
  createId = randomUUID,
}: {
  database: DatabaseSync;
  now?: () => number;
  createId?: () => string;
}): EventRepository {
  database.exec(`CREATE TABLE IF NOT EXISTS business_events (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT UNIQUE NOT NULL,
    created_at TEXT NOT NULL,
    chat_id TEXT,
    task_id TEXT,
    entity_id TEXT,
    required_scopes TEXT NOT NULL,
    body TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS business_events_chat ON business_events(chat_id, sequence);
  CREATE INDEX IF NOT EXISTS business_events_task ON business_events(task_id, sequence);
  CREATE INDEX IF NOT EXISTS business_events_entity ON business_events(entity_id, sequence);`);
  function latestSequence(): number {
    const row = database
      .prepare('SELECT COALESCE(MAX(sequence), 0) AS seq FROM business_events')
      .get();
    const sequence = Number(row?.seq);
    if (!Number.isSafeInteger(sequence))
      throw new Error('Event cursor exceeds safe integer range.');
    return sequence;
  }
  function decode(row: Record<string, unknown>): BusinessEvent {
    if (typeof row.body !== 'string') throw new Error('Invalid stored event body.');
    const body = BusinessEventSchema.omit({ sequence: true }).parse(parseWireJson(row.body));
    const event = BusinessEventSchema.parse({ ...body, sequence: row.sequence });
    const scopes =
      typeof row.required_scopes === 'string'
        ? z.array(z.string()).parse(parseWireJson(row.required_scopes))
        : null;
    if (
      row.event_id !== event.eventId ||
      row.chat_id !== event.chatId ||
      row.task_id !== event.taskId ||
      row.entity_id !== event.entityId ||
      row.created_at !== event.createdAt ||
      JSON.stringify(scopes) !== JSON.stringify(event.requiredScopes)
    )
      throw new Error('Stored event identity does not match its indexed fields.');
    return event;
  }
  return Object.freeze({
    append(input: BusinessEventInput): BusinessEvent {
      const parsed = BusinessEventInputSchema.parse(input);
      const envelope = {
        ...parsed,
        schemaVersion: 1,
        eventId: createId(),
        createdAt: new Date(now()).toISOString(),
      };
      // Validate before writing; all financial input remains intact in the authoritative record.
      BusinessEventSchema.parse({ ...envelope, sequence: 1 });
      const result = database
        .prepare(
          `INSERT INTO business_events
        (event_id, created_at, chat_id, task_id, entity_id, required_scopes, body)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          envelope.eventId,
          envelope.createdAt,
          parsed.chatId,
          parsed.taskId,
          parsed.entityId,
          JSON.stringify(parsed.requiredScopes),
          JSON.stringify(envelope),
        );
      return BusinessEventSchema.parse({ ...envelope, sequence: Number(result.lastInsertRowid) });
    },
    read(query: EventQuery): EventPage {
      const input = EventQuerySchema.parse(query);
      const filters = ['sequence > ?'];
      const bindings: SQLInputValue[] = [input.after];
      for (const [column, value] of [
        ['chat_id', input.chatId],
        ['task_id', input.taskId],
        ['entity_id', input.entityId],
      ] as const) {
        if (value !== undefined) {
          filters.push(`${column} = ?`);
          bindings.push(value);
        }
      }
      if (input.allowedScopes.length) {
        filters.push(
          `NOT EXISTS (SELECT 1 FROM json_each(required_scopes) AS grant WHERE grant.value NOT IN (${input.allowedScopes.map(() => '?').join(',')}))`,
        );
        bindings.push(...input.allowedScopes);
      } else filters.push('json_array_length(required_scopes) = 0');
      const rows = database
        .prepare(
          `SELECT sequence, event_id, created_at, chat_id, task_id, entity_id, required_scopes, body FROM business_events WHERE ${filters.join(' AND ')} ORDER BY sequence LIMIT ?`,
        )
        .all(...bindings, input.limit + 1);
      const events = rows.slice(0, input.limit).map(decode);
      if (
        events.some(
          (event) =>
            event.requiredScopes.some(
              (scope) => !input.allowedScopes.some((allowed) => allowed === scope),
            ) ||
            (input.chatId !== undefined && event.chatId !== input.chatId) ||
            (input.taskId !== undefined && event.taskId !== input.taskId) ||
            (input.entityId !== undefined && event.entityId !== input.entityId),
        )
      )
        throw new Error('Stored event outside query scope.');
      return {
        events,
        hasMore: rows.length > input.limit,
        nextCursor: events.at(-1)?.sequence ?? input.after,
        latestSequence: latestSequence(),
      };
    },
    latestSequence,
    transaction<T>(work: () => T): T {
      const failure = (): Error =>
        new Error('Network/async work cannot run inside a business event transaction.');
      requireSynchronousCallback(work, failure);
      // SAVEPOINT composes with the existing SQLite business transaction; no nested BEGIN.
      const savepoint = 'event_' + randomUUID().replaceAll('-', '');
      database.exec(`SAVEPOINT ${savepoint}`);
      try {
        const result = work();
        requireSynchronousResult(result, failure);
        database.exec(`RELEASE SAVEPOINT ${savepoint}`);
        return result;
      } catch (error) {
        database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}; RELEASE SAVEPOINT ${savepoint}`);
        throw error;
      }
    },
  });
}
