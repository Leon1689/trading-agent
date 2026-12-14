import { z } from 'zod';
import {
  NotificationPolicySchema,
  NotificationQuerySchema,
  NotificationPageSchema,
  RetentionNoticeSchema,
  RetentionPreviewSchema,
  RetentionApplySchema,
  NoticeRestoreSchema,
} from '../../contracts/src/notification-retention.ts';
import type { NotificationQuery } from '../../contracts/src/notification-retention.ts';
import { NotificationRetentionService } from '../../application/src/notification-retention.ts';
import type { NotificationHuman } from '../../application/src/notification-retention.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

interface NotificationStore {
  get(kind: string, id: string): unknown;
  require(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  notificationPage(query: NotificationQuery): unknown;
  notificationCandidates(cutoff: string): unknown;
  append(value: object): void;
  transaction<T>(work: () => T): T;
}
export function createNotificationRetentionAdapter(
  store: NotificationStore,
  now: () => number,
): Readonly<NotificationRetentionAdapter> {
  function parse<T>(schema: z.ZodType<T>, value: unknown, persisted = false): T {
    const result = schema.safeParse(value);
    if (!result.success)
      throw new TradingError(
        persisted ? 'INVALID_RECORD' : 'INVALID_INPUT',
        persisted ? '通知持久记录格式无效，请保留数据并核对。' : '通知保留参数无效。',
        persisted ? 500 : 400,
      );
    return result.data;
  }
  const policyRecord = z.object({
    revision: NotificationPolicySchema.shape.revision,
    days: NotificationPolicySchema.shape.days,
  });
  const service = new NotificationRetentionService(
    {
      policy: () => {
        const value = store.get('settings', 'notification-retention');
        return value === null ? { revision: 0, days: null } : parse(policyRecord, value, true);
      },
      savePolicy: (value) =>
        parse(
          policyRecord,
          store.put('settings', 'notification-retention', { days: value.days }, value.revision),
          true,
        ),
      page: (query) => parse(NotificationPageSchema, store.notificationPage(query), true),
      candidates: (cutoff) =>
        parse(
          z.strictObject({
            items: z.array(RetentionNoticeSchema).max(100),
            total: z.number().int().nonnegative(),
          }),
          store.notificationCandidates(cutoff),
          true,
        ),
      require: (id) => parse(RetentionNoticeSchema, store.require('notification', id), true),
      save: (record, revision) =>
        parse(RetentionNoticeSchema, store.put('notification', record.id, record, revision), true),
      audit: (value) => store.append(value),
      transaction: (work) => store.transaction(work),
    },
    now,
  );
  return Object.freeze({
    policy: (context: NotificationHuman) => service.policy(context),
    list: (input: unknown, context: NotificationHuman) =>
      service.list(parse(NotificationQuerySchema, input), context),
    configure: (input: unknown, context: NotificationHuman) =>
      service.configure(parse(NotificationPolicySchema, input), context),
    preview: (context: NotificationHuman) =>
      parse(RetentionPreviewSchema, service.preview(context), true),
    apply: (input: unknown, context: NotificationHuman) =>
      service.apply(parse(RetentionApplySchema, input), context),
    restore: (input: unknown, context: NotificationHuman) =>
      service.restore(parse(NoticeRestoreSchema, input), context),
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface NotificationRetentionAdapter {
  policy(context: NotificationHuman): ReturnType<NotificationRetentionService['policy']>;
  list(
    input: unknown,
    context: NotificationHuman,
  ): ReturnType<NotificationRetentionService['list']>;
  configure(
    input: unknown,
    context: NotificationHuman,
  ): ReturnType<NotificationRetentionService['configure']>;
  preview(context: NotificationHuman): ReturnType<NotificationRetentionService['preview']>;
  apply(
    input: unknown,
    context: NotificationHuman,
  ): ReturnType<NotificationRetentionService['apply']>;
  restore(
    input: unknown,
    context: NotificationHuman,
  ): ReturnType<NotificationRetentionService['restore']>;
}
