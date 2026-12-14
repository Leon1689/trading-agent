import { parseWireJson } from '../../contracts/src/wire-json.ts';
import { requireSynchronousCallback, requireSynchronousResult } from './synchronous-transaction.ts';
import { LedgerEventOriginSchema } from '../../contracts/src/ledger-event-origin.ts';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import {
  LedgerStateSchema,
  LedgerMetadataSchema,
  LedgerHistorySchema,
  LedgerActionsSchema,
  LedgerBodySchema,
  LedgerPreviousSchema,
  LedgerEventSchema,
} from '../../contracts/src/options-ledger.ts';
import { emptyLedger, LedgerError } from '../../domain/src/options-ledger.ts';
import type {
  LedgerState,
  LedgerEvent,
  LedgerRepository,
} from '../../domain/src/options-ledger-types.ts';

function assertState(value: unknown): asserts value is LedgerState {
  if (!LedgerStateSchema.safeParse(value).success)
    throw new LedgerError('账本数据或版本无效，请保留数据库并核对备份', 409);
}
function stateFrom(text: string): LedgerState {
  let value: unknown;
  try {
    value = parseWireJson(text);
  } catch {
    throw new LedgerError('账本数据损坏，请保留数据库并核对备份', 409);
  }
  assertState(value);
  return value;
}
/** Existing schema and atomic current/history/outbox writes; does not migrate monetary values. */
export class SqliteOptionsLedgerRepository implements LedgerRepository {
  readonly db: DatabaseSync;
  private readonly eventOrigin: () => unknown;
  constructor(path: string, options: { eventOrigin?: () => unknown } = {}) {
    this.eventOrigin = options.eventOrigin ?? (() => null);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    try {
      chmodSync(path, 0o600);
      this.db.exec(
        'PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS history (revision INTEGER PRIMARY KEY, date TEXT NOT NULL, action TEXT NOT NULL, before_json TEXT NOT NULL, after_json TEXT NOT NULL);',
      );
      this.db
        .prepare('INSERT OR IGNORE INTO ledger(id,body) VALUES(1,?)')
        .run(JSON.stringify(emptyLedger()));
      const state = this.read();
      this.db.exec(`CREATE TABLE IF NOT EXISTS ledger_event_metadata (
      id INTEGER PRIMARY KEY CHECK(id=1), source_id TEXT NOT NULL, starts_after_revision INTEGER NOT NULL
    ); CREATE TABLE IF NOT EXISTS ledger_events (
      revision INTEGER PRIMARY KEY, event_id TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL, body TEXT NOT NULL
    );`);
      this.db
        .prepare('INSERT OR IGNORE INTO ledger_event_metadata VALUES(1,?,?)')
        .run(randomUUID(), state.revision);
      this.eventSource();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  read(): LedgerState {
    return stateFrom(
      LedgerBodySchema.parse(this.db.prepare('SELECT body FROM ledger WHERE id=1').get()).body,
    );
  }
  history(): { revision: number; date: string; action: string }[] {
    return LedgerHistorySchema.parse(
      this.db
        .prepare('SELECT revision,date,action FROM history ORDER BY revision DESC LIMIT 30')
        .all(),
    );
  }
  actionsAfter(revision: number): string[] {
    return LedgerActionsSchema.parse(
      this.db.prepare('SELECT action FROM history WHERE revision>?').all(revision),
    ).map((row) => row.action);
  }
  previous(revision: number): LedgerState | null {
    const row = this.db.prepare('SELECT before_json FROM history WHERE revision=?').get(revision);
    return row ? stateFrom(LedgerPreviousSchema.parse(row).before_json) : null;
  }
  stateAfter(revision: number): LedgerState | null {
    const row = this.db
      .prepare('SELECT after_json AS body FROM history WHERE revision=?')
      .get(revision);
    return row ? stateFrom(LedgerBodySchema.parse(row).body) : null;
  }
  eventSource(): { sourceId: string; startsAfterRevision: number } {
    const metadata = LedgerMetadataSchema.parse(
      this.db
        .prepare('SELECT source_id,starts_after_revision FROM ledger_event_metadata WHERE id=1')
        .get(),
    );
    return { sourceId: metadata.source_id, startsAfterRevision: metadata.starts_after_revision };
  }
  readEvents({ after, limit }: { after: number; limit: number }): LedgerEvent[] {
    return this.db
      .prepare('SELECT body FROM ledger_events WHERE revision>? ORDER BY revision LIMIT ?')
      .all(after, limit)
      .map((row) => LedgerEventSchema.parse(parseWireJson(LedgerBodySchema.parse(row).body)));
  }
  transaction<T>(run: () => T): T {
    const failure = (): Error => new LedgerError('账本事务只允许同步本地操作。', 500);
    requireSynchronousCallback(run, failure);
    if (this.db.isTransaction) throw new LedgerError('账本事务不能嵌套开启。', 500);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      requireSynchronousResult(result, failure);
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }
  commit(
    state: LedgerState,
    before: string,
    after: string,
    action: string,
    event: LedgerEvent,
  ): void {
    if (!this.db.isTransaction) throw new LedgerError('账本提交必须处于调用方事务中。', 500);
    assertState(state);
    LedgerEventSchema.parse(event);
    const current = this.read();
    const source = this.eventSource();
    if (
      current.revision + 1 !== state.revision ||
      JSON.stringify(current) !== before ||
      JSON.stringify(state) !== after ||
      event.revision !== state.revision ||
      event.payload.revision !== state.revision ||
      event.payload.action !== action ||
      event.sourceId !== source.sourceId ||
      event.eventId !== `${source.sourceId}:${state.revision}` ||
      event.payload.beforeHash !== createHash('sha256').update(before).digest('hex') ||
      event.payload.afterHash !== createHash('sha256').update(after).digest('hex')
    )
      throw new LedgerError('账本版本、原状态、事件身份或摘要不一致。', 409);
    // Origin is supplied only by the host, never by an imported ledger or command payload.
    const { origin: _untrustedOrigin, ...core } = event;
    const rawOrigin = this.eventOrigin();
    const origin = rawOrigin == null ? undefined : LedgerEventOriginSchema.parse(rawOrigin);
    const persisted = { ...core, ...(origin ? { origin } : {}) };
    this.db.prepare('UPDATE ledger SET body=? WHERE id=1').run(after);
    this.db
      .prepare('INSERT INTO history VALUES(?,?,?,?,?)')
      .run(state.revision, event.createdAt, action, before, after);
    this.db
      .prepare('INSERT INTO ledger_events VALUES(?,?,?,?)')
      .run(state.revision, event.eventId, event.createdAt, JSON.stringify(persisted));
  }
  close(): void {
    this.db.close();
  }
}
