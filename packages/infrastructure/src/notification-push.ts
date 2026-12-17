import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { TradingError } from '../../domain/src/trading-error.ts';
import { RetentionNoticeSchema } from '../../contracts/src/notification-retention.ts';
import { PushRecordSchema, pushMessage } from '../../contracts/src/notification-push.ts';
import type { PushPermit, PushRecord } from '../../contracts/src/notification-push.ts';
import { NotificationPushService } from '../../application/src/notification-push.ts';
import { createPushover } from './pushover.ts';

export interface PushStore {
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  append(value: object): void;
  transaction<T>(work: () => T): T;
}
function invalid(): never {
  throw new TradingError('PUSH_RECORD_INVALID', '无法核实投递记录，请保留记录并检查。', 500);
}
function parse(raw: unknown, id: string): PushRecord {
  const record = PushRecordSchema.safeParse(raw);
  if (!record.success || record.data.id !== id) invalid();
  return record.data;
}
const kind = 'notificationPush';
/** Each signed review is valid only for this process, browser session, notice and revision. */
export function createNotificationPushAdapter(
  store: PushStore,
  now: () => number,
  config: unknown,
  options?: Parameters<typeof createPushover>[1],
): NotificationPushService {
  return manualNotification(store, now, createPushover(config, options), pushMessage);
}
export function manualNotification(
  store: PushStore,
  now: () => number,
  transport: ReturnType<typeof createPushover>,
  message: string,
): NotificationPushService {
  const secret = randomBytes(32);
  const sign = (value: Omit<PushPermit, 'proof'>, session: string): Buffer =>
    createHmac('sha256', secret)
      .update(
        JSON.stringify([
          transport.channel().provider,
          message,
          session,
          value.id,
          value.revision,
          value.expiresAt,
        ]),
      )
      .digest();
  function receipt(id: string): PushRecord | null {
    const value = store.get(kind, id);
    return value === null ? null : parse(value, id);
  }
  return new NotificationPushService({
    now,
    generateId: randomUUID,
    ...transport,
    issue: (v, s) => sign(v, s).toString('hex'),
    matches: (v, s) => timingSafeEqual(sign(v, s), Buffer.from(v.proof, 'hex')),
    transaction: (work) => store.transaction(work),
    receipt,
    notice: (id) => {
      const entry = RetentionNoticeSchema.safeParse(store.get('notification', id));
      if (!entry.success || entry.data.id !== id)
        throw new TradingError('PUSH_NOTICE_MISSING', '未找到可核对的通知。', 404);
      const { revision, read, archivedAt } = entry.data;
      return { id, revision, read, archivedAt };
    },
    reserve: (claim) => {
      const row = parse(store.put(kind, claim.id, { ...claim, status: 'PENDING' }, 0), claim.id);
      if (
        row.status !== 'PENDING' ||
        row.attempt !== claim.attempt ||
        row.noticeRevision !== claim.noticeRevision ||
        row.startedAt !== claim.startedAt
      )
        invalid();
      store.append({
        operation: 'notification.push.claim',
        attempt: claim.attempt,
        status: 'PENDING',
      });
    },
    finish: (claim, status) => {
      const previous = receipt(claim.id);
      if (
        !previous ||
        previous.status !== 'PENDING' ||
        previous.attempt !== claim.attempt ||
        previous.noticeRevision !== claim.noticeRevision ||
        previous.startedAt !== claim.startedAt
      )
        invalid();
      const row = parse(store.put(kind, claim.id, { ...claim, status }, 1), claim.id);
      if (
        row.status !== status ||
        row.attempt !== claim.attempt ||
        row.noticeRevision !== claim.noticeRevision ||
        row.startedAt !== claim.startedAt
      )
        invalid();
      store.append({ operation: 'notification.push.result', attempt: claim.attempt, status });
    },
  });
}
