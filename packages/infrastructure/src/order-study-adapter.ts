import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { createOrderStudies } from '../../application/src/order-study.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
interface Store {
  db: DatabaseSync;
  transaction<T>(work: () => T): T;
  require(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  append(value: object): unknown;
}
const stored = z
  .object({ id: z.string(), revision: z.number().int().positive(), updatedAt: z.string() })
  .passthrough();
const kind = 'orderStudy';
const receiptKind = 'orderStudyObservation';
function read(value: unknown, id: string, isReceipt = false): unknown {
  const row = stored.safeParse(value);
  if (!row.success || row.data.id !== id || (isReceipt && row.data.revision !== 1))
    throw new TradingError('STUDY_EVIDENCE_INVALID', '本地核对记录版本或身份无效。', 409);
  const { id: storedId, revision, updatedAt: _updatedAt, ...body } = row.data;
  return isReceipt ? body : { id: storedId, revision, ...body };
}
export function createOrderStudyAdapter(input: {
  store: Store;
  now(): number;
  configured(): boolean;
  listed(accountId: string): boolean;
}): ReturnType<typeof createOrderStudies> {
  const { store } = input;
  function get(type: string, id: string): unknown {
    if (!store.db.prepare('SELECT 1 FROM records WHERE kind=? AND id=?').get(type, id)) return null;
    return read(store.require(type, id), id, type === receiptKind);
  }
  return createOrderStudies({
    now: input.now,
    configured: input.configured,
    listed: input.listed,
    digest: (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex'),
    transaction: (work) => store.transaction(work),
    load: (id) => get(kind, id),
    list: (account, offset) =>
      z
        .array(z.object({ id: z.string() }))
        .parse(
          store.db
            .prepare(
              "SELECT id FROM records WHERE kind=? AND json_extract(body,'$.spec.accountId')=? ORDER BY rowid DESC LIMIT 11 OFFSET ?",
            )
            .all(kind, account, offset),
        )
        .map((v) => v.id),
    put: (record) => {
      const row = store.put(kind, record.id, record, record.revision - 1);
      store.append({
        operation: 'order.study.local',
        studyId: record.id,
        revision: record.revision,
        state: record.state,
        orderSubmitted: false,
      });
      return read(row, record.id);
    },
    receipt: (id) => get(receiptKind, id),
    remember: (id, value) => {
      store.put(receiptKind, id, value, 0);
    },
  });
}
