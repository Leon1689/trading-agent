import { createHash, createHmac, randomUUID, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { PersonalRecordService } from '../../application/src/personal-records.ts';
import type { PersonalRecordState } from '../../application/src/personal-records.ts';
import type {
  PersonalRecordKind,
  PersonalRecordPage,
  PersonalRecordPrepare,
} from '../../contracts/src/personal-records.ts';
import { WatchlistRecordSchema } from '../../contracts/src/watchlist.ts';
import { assertTrading, TradingError } from '../../domain/src/trading-error.ts';
interface PersonalStore {
  db: DatabaseSync;
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, body: object, revision: number): unknown;
  append(event: object): void;
  transaction<T>(work: () => T): T;
}
const kinds = { CHAT: 'chat', FILE: 'file', WATCHLIST: 'watchlist' } as const;
const meta = {
  id: z.string().min(1).max(160),
  revision: z.number().int().positive(),
  updatedAt: z.iso.datetime(),
};
const chat = z.object({
  ...meta,
  title: z.string(),
  status: z.enum(['IDLE', 'RUNNING', 'FAILED']),
  deleted: z.boolean().default(false),
  messages: z.array(
    z.object({ role: z.string(), content: z.string(), createdAt: z.string().optional() }),
  ),
  pinned: z.boolean(),
  archived: z.boolean(),
  piMessages: z.array(z.unknown()),
  events: z.array(z.unknown()),
  nativeSession: z.unknown().optional(),
});
const file = z.object({
  ...meta,
  name: z.string(),
  mimeType: z.string(),
  bytes: z.number().int().nonnegative(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
  content: z.string().optional(),
  dataBase64: z.string().optional(),
  createdAt: z.string(),
});
function invalid(): never {
  throw new TradingError('PERSONAL_RECORD_INVALID', '记录或校验值无效，已保留原数据。', 409);
}
function valid<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) invalid();
  return result.data;
}
function fingerprint(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}
function project(store: PersonalStore, kind: PersonalRecordKind, id: string): PersonalRecordState {
  const raw = store.get(kinds[kind], id);
  assertTrading(raw, 'PERSONAL_RECORD_STALE', '记录已变化，请重新查看。', 409);
  const metadata = valid(z.object(meta), raw);
  if (metadata.id !== id) invalid();
  const state = {
    ...metadata,
    managed: z.uuid().safeParse(id).success,
    trashed: false,
    running: false,
    native: false,
    fingerprint: fingerprint(JSON.stringify(raw)),
  };
  const revision = metadata.revision;
  if (kind === 'CHAT') {
    const row = valid(chat, raw);
    return {
      ...state,
      label: row.title,
      trashed: row.deleted,
      running: row.status === 'RUNNING',
      native: row.nativeSession != null || row.piMessages.length > 0,
      record: {
        kind,
        id,
        revision,
        title: row.title,
        deleted: row.deleted,
        messages: row.messages,
      },
    };
  }
  if (kind === 'FILE') {
    const { name, mimeType, content, dataBase64, bytes, checksum } = valid(file, raw);
    if ((content === undefined) === (dataBase64 === undefined)) invalid();
    const decoded =
      dataBase64 !== undefined ? Buffer.from(dataBase64, 'base64') : Buffer.from(content ?? '');
    if (
      decoded.length !== bytes ||
      (dataBase64 !== undefined && decoded.toString('base64') !== dataBase64) ||
      fingerprint(mimeType === 'application/pdf' ? decoded : (content ?? dataBase64 ?? '')) !==
        checksum
    )
      invalid();
    return {
      ...state,
      label: name,
      record: {
        kind,
        id,
        revision,
        name,
        mimeType,
        bytes,
        checksum,
        ...(dataBase64 === undefined ? { content } : { dataBase64 }),
      },
    };
  }
  const { key, title, platform, marketId, symbol, removed } = valid(WatchlistRecordSchema, raw);
  if (key !== id || removed) invalid();
  return {
    ...state,
    managed: true,
    label: title,
    record: { kind, id, revision, title, platform, marketId, symbol },
  };
}
/** A reference blocks hard deletion even when it lives outside the currently displayed page. Never return the referring data. */
function linked(db: DatabaseSync, input: PersonalRecordPrepare): boolean {
  // UUIDs contain only ASCII letters, digits and hyphens. Expand JSON only where a unicode escape could hide a reference.
  if (input.kind === 'WATCHLIST') return false;
  const id = input.id;
  if (
    db
      .prepare(
        'SELECT 1 FROM records WHERE NOT (kind=? AND id=?) AND (instr(id,?)>0 OR instr(body,?)>0 OR (instr(body,char(92)||char(117))>0 AND EXISTS(SELECT 1 FROM json_tree(records.body) WHERE instr(atom,?)>0 OR instr(key,?)>0))) LIMIT 1',
      )
      .get(kinds[input.kind], id, id, id, id, id)
  )
    return true;
  if (
    !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='business_events'").get()
  )
    return false;
  return Boolean(
    db
      .prepare(
        'SELECT 1 FROM business_events WHERE chat_id=? OR entity_id=? OR task_id=? OR instr(body,?)>0 OR (instr(body,char(92)||char(117))>0 AND EXISTS(SELECT 1 FROM json_tree(business_events.body) WHERE instr(atom,?)>0 OR instr(key,?)>0)) LIMIT 1',
      )
      .get(id, id, id, id, id, id),
  );
}
/** Listing reads labels and versions only. Hash and validate the selected payload at preview and confirmation. */
function pageRecords(
  db: DatabaseSync,
  kind: PersonalRecordKind,
  offset: number,
): PersonalRecordPage {
  const rows = db
    .prepare(
      `SELECT id,revision,updated_at AS updatedAt,
      CASE WHEN kind='file' THEN json_extract(body,'$.name') ELSE json_extract(body,'$.title') END AS label,
      CASE WHEN kind='chat' AND json_type(body,'$.deleted')='true' THEN 1 ELSE 0 END AS trashed
      FROM records WHERE kind=? AND (kind<>'watchlist' OR COALESCE(json_extract(body,'$.removed'),0)=0)
      ORDER BY updated_at DESC,id LIMIT 11 OFFSET ?`,
    )
    .all(kinds[kind], offset);
  const items = rows.slice(0, 10).map((row) => {
    const item = valid(
      z.object({ ...meta, label: z.string(), trashed: z.union([z.literal(0), z.literal(1)]) }),
      row,
    );
    return { ...item, trashed: item.trashed === 1 };
  });
  return { kind, offset, items, hasMore: rows.length > 10 };
}
export function createPersonalRecordAdapter(
  store: PersonalStore,
  now: () => number,
): PersonalRecordService {
  const secret = randomBytes(32);
  return new PersonalRecordService({
    page: ({ kind, offset }) => pageRecords(store.db, kind, offset),
    read: ({ kind, id }) => project(store, kind, id),
    linked: (input) => linked(store.db, input),
    remove: ({ kind, id, revision }) => {
      if (kind === 'WATCHLIST') {
        const current = valid(WatchlistRecordSchema, store.get('watchlist', id));
        store.put('watchlist', id, { ...current, removed: true, title: '' }, revision);
        return;
      }
      // Fixed kinds and revision predicates only. No caller can supply a table or arbitrary record type.
      const sql =
        kind === 'CHAT'
          ? "DELETE FROM records WHERE kind='chat' AND id=? AND revision=? AND json_extract(body,'$.deleted')=1 AND json_extract(body,'$.status') IN ('IDLE','FAILED')"
          : "DELETE FROM records WHERE kind='file' AND id=? AND revision=?";
      const result = store.db.prepare(sql).run(id, revision);
      assertTrading(
        Number(result.changes) === 1,
        'PERSONAL_RECORD_STALE',
        '记录已变化，请重新查看。',
        409,
      );
    },
    used: (nonce) => store.get('personalRecordReceipt', nonce) !== null,
    receipt: ({ ticket, kind, action, revision }) => {
      const receipt = { kind, action, previousRevision: revision };
      store.put('personalRecordReceipt', ticket.nonce, receipt, 0);
      store.append({
        operation: action === 'REMOVE' ? 'personal-record.removed' : 'personal-record.exported',
        ...receipt,
        receiptId: ticket.nonce,
      });
    },
    transaction: (work) => store.transaction(work),
    sign: (value, key) =>
      createHmac('sha256', secret)
        .update(JSON.stringify([key, value]))
        .digest('hex'),
    nonce: randomUUID,
    now,
  });
}
