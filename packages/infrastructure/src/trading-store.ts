import { parseWireJson } from '../../contracts/src/wire-json.ts';
import { RequestCorrelationSchema } from '../../contracts/src/run-diagnostics.ts';
import type { RequestCorrelation } from '../../domain/src/run-diagnostics.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpRequestDiagnosticsSchema } from '../../contracts/src/http-diagnostics.ts';
import type { HttpRequestDiagnostics } from '../../contracts/src/http-diagnostics.ts';
import { requireSynchronousCallback, requireSynchronousResult } from './synchronous-transaction.ts';
/** Private SQLite records with optimistic revisions and append-only operation events. */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { assertTrading as requireThat, TradingError } from '../../domain/src/trading-error.ts';
import type { SQLInputValue } from 'node:sqlite';
import { NotificationQuerySchema } from '../../contracts/src/notification-retention.ts';
import type { NotificationQuery } from '../../contracts/src/notification-retention.ts';

export interface StoredRecord {
  id: string;
  revision: number;
  updatedAt: string;
  [field: string]: unknown;
}
const rowSchema = z.object({
  id: z.string().min(1).max(160),
  revision: z.number().int().positive(),
  body: z.string(),
  updated_at: z.iso.datetime(),
});
const bodySchema = z.record(z.string(), z.unknown());
function decodeBody(value: string): Record<string, unknown> {
  try {
    return bodySchema.parse(parseWireJson(value));
  } catch {
    throw new TradingError('INVALID_RECORD', '持久化记录无效，请保留数据并核对。', 500);
  }
}
function decodeRow(value: unknown): StoredRecord {
  const parsed = rowSchema.safeParse(value);
  if (!parsed.success) throw new TradingError('INVALID_RECORD', '持久化记录元信息无效。', 500);
  const row = parsed.data;
  const body = decodeBody(row.body);
  // put() stores metadata in columns only. Never hide a contradictory embedded identity.
  const metadata = { id: row.id, revision: row.revision, updatedAt: row.updated_at };
  if (
    Object.entries(metadata).some(([key, value]) => Object.hasOwn(body, key) && body[key] !== value)
  )
    throw new TradingError('INVALID_RECORD', '持久化记录正文与索引元信息不一致。', 500);
  return { ...body, ...metadata };
}
function encodeBody(value: object): string {
  try {
    requireThat(value !== null && !Array.isArray(value), 'INVALID_RECORD', '记录必须是对象。');
    const encoded = JSON.stringify(value, (_key, child: unknown) => {
      requireThat(
        typeof child !== 'number' || Number.isFinite(child),
        'INVALID_RECORD',
        '记录不能包含非有限数值。',
      );
      return child;
    });
    requireThat(typeof encoded === 'string', 'INVALID_RECORD', '记录无法序列化。');
    decodeBody(encoded);
    return encoded;
  } catch {
    throw new TradingError('INVALID_RECORD', '记录必须是可序列化对象且包含有限数值。');
  }
}
function identifier(kind: string, id: string): void {
  requireThat(
    typeof kind === 'string' &&
      kind.length > 0 &&
      kind.length <= 160 &&
      typeof id === 'string' &&
      id.length > 0 &&
      id.length <= 160,
    'INVALID_ID',
    '记录标识无效。',
  );
}
interface PageInput {
  limit?: number;
  offset?: number;
}
interface ChatQuery extends PageInput {
  selectedAccountId?: string | null;
  query?: string;
  includeArchived?: boolean;
  includeDeleted?: boolean;
}

export class TradingStore {
  readonly db: DatabaseSync;
  private readonly operationScopes = new AsyncLocalStorage<{
    info: RequestCorrelation;
    active: boolean;
  }>();

  requestDiagnostics(): HttpRequestDiagnostics | null {
    const scope = this.requestScopes.getStore();
    return scope?.active ? HttpRequestDiagnosticsSchema.parse(scope.info) : null;
  }

  operationCorrelation(): RequestCorrelation | null {
    const scope = this.operationScopes.getStore();
    return scope?.active ? RequestCorrelationSchema.parse(scope.info) : null;
  }

  async withOperationCorrelation<T>(
    info: RequestCorrelation,
    action: () => Promise<T>,
  ): Promise<T> {
    const scope = { info: RequestCorrelationSchema.parse(info), active: true };
    return this.operationScopes.run(scope, async () => {
      try {
        return await action();
      } finally {
        scope.active = false;
      }
    });
  }

  private readonly requestScopes = new AsyncLocalStorage<{
    info: HttpRequestDiagnostics;
    active: boolean;
  }>();

  async withRequestDiagnostics<T>(
    info: HttpRequestDiagnostics,
    action: () => Promise<T>,
  ): Promise<T> {
    const scope = { info: HttpRequestDiagnosticsSchema.parse(info), active: true };
    return this.requestScopes.run(scope, async () => {
      try {
        return await action();
      } finally {
        // Detached work must use its own durable task/run diagnostics.
        scope.active = false;
      }
    });
  }

  constructor(path: string) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    try {
      chmodSync(path, 0o600);
      this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,body TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(kind,id));
      CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,at TEXT NOT NULL,body TEXT NOT NULL);`);
      this.db.prepare("INSERT OR IGNORE INTO meta VALUES('schema_version','1')").run();
      requireThat(
        this.db.prepare("SELECT value FROM meta WHERE key='schema_version'").get()?.value === '1',
        'SCHEMA_VERSION',
        '数据库版本不受支持；请保留数据并使用匹配版本。',
        409,
      );
    } catch (error) {
      this.db.close();
      throw error;
    }
  }
  get(kind: string, id: string): StoredRecord | null {
    identifier(kind, id);
    const row = this.db.prepare('SELECT * FROM records WHERE kind=? AND id=?').get(kind, id);
    return row ? decodeRow(row) : null;
  }
  require(kind: string, id: string): StoredRecord {
    const row = this.get(kind, id);
    requireThat(row, 'NOT_FOUND', '记录不存在。', 404);
    return row;
  }
  list(kind: string, { limit = 200, offset = 0 }: PageInput = {}): StoredRecord[] {
    identifier(kind, 'list');
    requireThat(
      Number.isInteger(limit) &&
        limit > 0 &&
        limit <= 1000 &&
        Number.isInteger(offset) &&
        offset >= 0,
      'INVALID_PAGE',
      '分页参数无效。',
    );
    return this.db
      .prepare('SELECT * FROM records WHERE kind=? ORDER BY updated_at DESC,id LIMIT ? OFFSET ?')
      .all(kind, limit, offset)
      .map(decodeRow);
  }
  /** Filter before the optional UI limit; risk callers omit limit to see every active obligation. */
  notificationPage(input: NotificationQuery): {
    items: StoredRecord[];
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  } {
    const query = NotificationQuerySchema.parse(input);
    const where = [
      "kind='notification'",
      query.view === 'active'
        ? "json_extract(body,'$.archivedAt') IS NULL"
        : "json_extract(body,'$.archivedAt') IS NOT NULL",
    ];
    if (query.filter !== 'all')
      where.push(`json_extract(body,'$.read')=${query.filter === 'read' ? 1 : 0}`);
    const clause = where.join(' AND ');
    const total = z
      .number()
      .int()
      .nonnegative()
      .parse(this.db.prepare(`SELECT count(*) AS n FROM records WHERE ${clause}`).get()?.n);
    const items = this.db
      .prepare(`SELECT * FROM records WHERE ${clause} ORDER BY updated_at DESC,id LIMIT ? OFFSET ?`)
      .all(query.limit, query.offset)
      .map(decodeRow);
    return {
      items,
      total,
      limit: query.limit,
      offset: query.offset,
      hasMore: query.offset + items.length < total,
    };
  }
  notificationCandidates(cutoff: string): { items: StoredRecord[]; total: number } {
    z.iso.datetime().parse(cutoff);
    const clause =
      "kind='notification' AND json_extract(body,'$.read')=1 AND json_extract(body,'$.archivedAt') IS NULL AND julianday(updated_at)<=julianday(?)";
    const total = z
      .number()
      .int()
      .nonnegative()
      .parse(this.db.prepare(`SELECT count(*) AS n FROM records WHERE ${clause}`).get(cutoff)?.n);
    const items = this.db
      .prepare(`SELECT * FROM records WHERE ${clause} ORDER BY updated_at ASC,id LIMIT 100`)
      .all(cutoff)
      .map(decodeRow);
    return { items, total };
  }
  /** Filter before the optional UI limit; risk callers omit limit to see every active obligation. */
  paperOrders({
    accountId,
    activeOnly = false,
    limit,
  }: { accountId?: string; activeOnly?: boolean; limit?: number } = {}): StoredRecord[] {
    requireThat(
      accountId === undefined ||
        (typeof accountId === 'string' && accountId.length > 0 && accountId.length <= 160),
      'INVALID_ID',
      '模拟账户标识无效。',
    );
    requireThat(
      typeof activeOnly === 'boolean' &&
        (limit === undefined || (Number.isInteger(limit) && limit > 0 && limit <= 1000)),
      'INVALID_PAGE',
      '模拟订单查询参数无效。',
    );
    const where = ["kind='order'"];
    const bindings: SQLInputValue[] = [];
    if (accountId !== undefined) {
      where.push("json_extract(body,'$.order.accountId')=?");
      bindings.push(accountId);
    }
    if (activeOnly) where.push("json_extract(body,'$.status') IN ('OPEN','PARTIALLY_FILLED')");
    if (limit !== undefined) bindings.push(limit);
    return this.db
      .prepare(
        `SELECT * FROM records WHERE ${where.join(' AND ')} ORDER BY updated_at DESC,id${limit === undefined ? '' : ' LIMIT ?'}`,
      )
      .all(...bindings)
      .map(decodeRow);
  }
  /** Poll due work in due-time order so newer or disabled alerts cannot starve older enabled alerts. */
  dueAlerts(now: number, limit: number): StoredRecord[] {
    requireThat(
      Number.isFinite(now) && Number.isInteger(limit) && limit >= 1 && limit <= 1000,
      'INVALID_PAGE',
      '提醒轮询时间或数量无效。',
    );
    return this.db
      .prepare(
        "SELECT * FROM records WHERE kind='alert' AND json_extract(body,'$.enabled')=1 AND json_type(body,'$.nextRunAt') IN ('integer','real') AND json_extract(body,'$.nextRunAt')<=? ORDER BY json_extract(body,'$.nextRunAt') ASC,id LIMIT ?",
      )
      .all(now, limit)
      .map(decodeRow);
  }
  /** Search all matching chats before pagination; abandoned/deleted chats remain recoverable. */
  searchChats({
    selectedAccountId,
    query = '',
    includeArchived = false,
    includeDeleted = false,
    limit = 200,
    offset = 0,
  }: ChatQuery = {}): {
    items: StoredRecord[];
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  } {
    requireThat(
      typeof includeArchived === 'boolean' &&
        typeof includeDeleted === 'boolean' &&
        typeof query === 'string' &&
        query.length <= 300 &&
        Number.isInteger(limit) &&
        limit > 0 &&
        limit <= 1000 &&
        Number.isInteger(offset) &&
        offset >= 0,
      'INVALID_PAGE',
      '会话搜索参数无效。',
    );
    const where = ["kind='chat'"];
    const bindings: SQLInputValue[] = [];
    if (selectedAccountId !== undefined) {
      where.push(
        "json_extract(body,'$.boundAccountId') IS ? AND NOT EXISTS(SELECT 1 FROM json_each(records.body,'$.messages') AS msg WHERE json_extract(msg.value,'$.role')='user' AND json_extract(msg.value,'$.selection.accountId') IS NOT ?)",
      );
      bindings.push(selectedAccountId, selectedAccountId);
    }
    if (!includeArchived) where.push("COALESCE(json_extract(body,'$.archived'),0)=0");
    if (!includeDeleted) where.push("COALESCE(json_extract(body,'$.deleted'),0)=0");
    if (query) {
      where.push(
        "(instr(lower(json_extract(body,'$.title')),lower(?))>0 OR EXISTS(SELECT 1 FROM json_each(records.body,'$.messages') AS msg WHERE instr(lower(json_extract(msg.value,'$.content')),lower(?))>0))",
      );
      bindings.push(query, query);
    }
    const clause = where.join(' AND ');
    const total = this.db
      .prepare(`SELECT count(*) AS n FROM records WHERE ${clause}`)
      .get(...bindings)?.n;
    const items = this.db
      .prepare(
        `SELECT * FROM records WHERE ${clause} ORDER BY COALESCE(json_extract(body,'$.pinned'),0) DESC,updated_at DESC,id LIMIT ? OFFSET ?`,
      )
      .all(...bindings, limit, offset)
      .map(decodeRow);
    return {
      items,
      total: Number(total),
      limit,
      offset,
      hasMore: offset + items.length < Number(total),
    };
  }
  dueRecords(kind: string, now: number, limit: number): StoredRecord[] {
    requireThat(
      ['brief', 'alert', 'assistantJob'].includes(kind) &&
        Number.isFinite(now) &&
        Number.isInteger(limit) &&
        limit >= 1 &&
        limit <= 1000,
      'INVALID_PAGE',
      '任务轮询参数无效。',
    );
    return this.db
      .prepare(
        "SELECT * FROM records WHERE kind=? AND json_extract(body,'$.enabled')=1 AND json_type(body,'$.nextRunAt') IN ('integer','real') AND json_extract(body,'$.nextRunAt')<=? ORDER BY json_extract(body,'$.nextRunAt'),id LIMIT ?",
      )
      .all(kind, now, limit)
      .map(decodeRow);
  }
  /** expectedRevision=0 creates exclusively; every update must name the revision read by the caller. */
  searchWatchlist({ limit = 50, offset = 0 }: PageInput = {}): {
    items: StoredRecord[];
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  } {
    requireThat(
      Number.isInteger(limit) &&
        limit > 0 &&
        limit <= 1000 &&
        Number.isInteger(offset) &&
        offset >= 0,
      'INVALID_PAGE',
      '收藏分页无效。',
    );
    const where = "kind='watchlist' AND COALESCE(json_extract(body,'$.removed'),0)=0";
    const total = z
      .number()
      .int()
      .nonnegative()
      .parse(this.db.prepare(`SELECT count(*) AS n FROM records WHERE ${where}`).get()?.n);
    const items = this.db
      .prepare(`SELECT * FROM records WHERE ${where} ORDER BY updated_at DESC,id LIMIT ? OFFSET ?`)
      .all(limit, offset)
      .map(decodeRow);
    return { items, total, limit, offset, hasMore: offset + items.length < total };
  }
  /** expectedRevision=0 creates exclusively; every update must name the revision read by the caller. */
  put(kind: string, id: string, body: object, expectedRevision: number): StoredRecord {
    identifier(kind, id);
    requireThat(
      typeof kind === 'string' && typeof id === 'string' && id.length > 0 && id.length <= 160,
      'INVALID_ID',
      '记录标识无效。',
    );
    requireThat(
      Number.isSafeInteger(expectedRevision) &&
        expectedRevision >= 0 &&
        expectedRevision < Number.MAX_SAFE_INTEGER,
      'REVISION_REQUIRED',
      '请提供已读取的记录版本。',
    );
    const normalized = decodeBody(encodeBody(body));
    const { id: _id, revision: _revision, updatedAt: _updatedAt, ...value } = normalized;
    const at = new Date().toISOString();
    if (expectedRevision === 0) {
      const r = this.db
        .prepare('INSERT OR IGNORE INTO records VALUES(?,?,1,?,?)')
        .run(kind, id, JSON.stringify(value), at);
      requireThat(Number(r.changes) === 1, 'VERSION_CONFLICT', '记录已存在，请刷新后重试。', 409);
    } else {
      const r = this.db
        .prepare(
          'UPDATE records SET revision=revision+1,body=?,updated_at=? WHERE kind=? AND id=? AND revision=?',
        )
        .run(JSON.stringify(value), at, kind, id, expectedRevision);
      requireThat(Number(r.changes) === 1, 'VERSION_CONFLICT', '记录已更新，请刷新后核对。', 409);
    }
    return this.require(kind, id);
  }
  append(event: object): void {
    const scope = this.requestScopes.getStore();
    const operation = this.operationScopes.getStore();
    const recorded = {
      ...event,
      ...(scope?.active ? { request: scope.info } : {}),
      ...(operation?.active ? { operationContext: operation.info } : {}),
    };
    this.db
      .prepare('INSERT INTO events(id,at,body) VALUES(?,?,?)')
      .run(randomUUID(), new Date().toISOString(), encodeBody(recorded));
  }
  events(limit = 100): Record<string, unknown>[] {
    requireThat(
      Number.isInteger(limit) && limit > 0 && limit <= 1000,
      'INVALID_PAGE',
      '审计数量无效。',
    );
    return this.db
      .prepare('SELECT seq,at,body FROM events ORDER BY seq DESC LIMIT ?')
      .all(limit)
      .map((row) => {
        requireThat(
          typeof row.body === 'string' &&
            typeof row.seq === 'number' &&
            Number.isSafeInteger(row.seq) &&
            typeof row.at === 'string',
          'INVALID_RECORD',
          '审计元信息无效。',
          500,
        );
        return { ...decodeBody(row.body), seq: row.seq, at: row.at };
      });
  }
  /** Only synchronous local state changes belong inside this transaction; network requests happen outside. */
  transaction<T>(fn: () => T): T {
    const failure = (): Error =>
      new TradingError('ASYNC_TRANSACTION', '事务内不能等待网络操作。', 500);
    requireSynchronousCallback(fn, failure);
    requireThat(!this.db.isTransaction, 'NESTED_TRANSACTION', '事务不能嵌套开启。', 500);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      requireSynchronousResult(result, failure);
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw error;
    }
  }
  close(): void {
    this.db.close();
  }
}
