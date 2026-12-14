import type {
  NotificationPolicy,
  NotificationQuery,
  NotificationPage,
  RetentionNotice,
  RetentionPreview,
  RetentionApply,
} from '../../contracts/src/notification-retention.ts';
import {
  eligibleForArchive,
  retentionCutoff,
  retentionPreviewLifetimeMs,
} from '../../domain/src/notification-retention.ts';
import { assertTrading as requireThat } from '../../domain/src/trading-error.ts';

export interface NotificationHuman {
  actor: string;
  authority: string;
}
export interface NotificationRetentionRepository {
  policy(): NotificationPolicy;
  savePolicy(value: NotificationPolicy): NotificationPolicy;
  page(query: NotificationQuery): NotificationPage;
  candidates(cutoff: string): { items: RetentionNotice[]; total: number };
  require(id: string): RetentionNotice;
  save(record: RetentionNotice, revision: number): RetentionNotice;
  audit(value: object): void;
  transaction<T>(work: () => T): T;
}
export class NotificationRetentionService {
  private readonly records: NotificationRetentionRepository;
  private readonly now: () => number;
  constructor(records: NotificationRetentionRepository, now: () => number) {
    this.records = records;
    this.now = now;
  }
  private human(context: NotificationHuman): void {
    requireThat(
      context.actor === 'human' && context.authority === 'HUMAN_UI',
      'HUMAN_REQUIRED',
      '请从已登录界面管理通知。',
      403,
    );
  }
  policy(context: NotificationHuman): NotificationPolicy {
    this.human(context);
    return this.records.policy();
  }
  list(query: NotificationQuery, context: NotificationHuman): NotificationPage {
    this.human(context);
    return this.records.page(query);
  }
  configure(value: NotificationPolicy, context: NotificationHuman): NotificationPolicy {
    this.human(context);
    return this.records.transaction(() => {
      const saved = this.records.savePolicy(value);
      this.records.audit({
        operation: 'notification.retention.configure',
        actor: 'human',
        revision: saved.revision,
        days: saved.days,
      });
      return saved;
    });
  }
  preview(context: NotificationHuman): RetentionPreview {
    this.human(context);
    const policy = this.records.policy();
    const at = this.now();
    const cutoff =
      policy.days === null ? null : new Date(retentionCutoff(at, policy.days)).toISOString();
    const found = cutoff === null ? { items: [], total: 0 } : this.records.candidates(cutoff);
    return {
      policyRevision: policy.revision,
      days: policy.days,
      preparedAt: new Date(at).toISOString(),
      expiresAt: new Date(at + retentionPreviewLifetimeMs).toISOString(),
      cutoff,
      items: found.items.map(({ id, revision, updatedAt }) => ({
        id,
        revision,
        lastChangedAt: updatedAt,
      })),
      totalEligible: found.total,
      hasMore: found.total > found.items.length,
    };
  }
  apply(input: RetentionApply, context: NotificationHuman): { archived: number } {
    this.human(context);
    return this.records.transaction(() => {
      const policy = this.records.policy();
      const at = this.now();
      const prepared = Date.parse(input.preparedAt);
      requireThat(
        prepared <= at && at - prepared <= retentionPreviewLifetimeMs,
        'PREVIEW_EXPIRED',
        '预览已过期或时点无效，请重新预览。',
        409,
      );
      requireThat(
        policy.revision === input.policyRevision && policy.days !== null,
        'VERSION_CONFLICT',
        '保留规则已变化，请重新预览。',
        409,
      );
      const cutoff = retentionCutoff(prepared, policy.days);
      const records = input.items.map((item) => {
        const record = this.records.require(item.id);
        requireThat(
          record.revision === item.revision && eligibleForArchive(record, cutoff),
          'VERSION_CONFLICT',
          '通知已变化或不符合归档规则，请重新预览。',
          409,
        );
        return record;
      });
      for (const record of records)
        this.records.save({ ...record, archivedAt: new Date(at).toISOString() }, record.revision);
      this.records.audit({
        operation: 'notification.retention.archive',
        actor: 'human',
        ids: records.map((record) => record.id),
        policyRevision: policy.revision,
        cutoff: new Date(cutoff).toISOString(),
      });
      return { archived: records.length };
    });
  }
  restore(input: { id: string; revision: number }, context: NotificationHuman): RetentionNotice {
    this.human(context);
    return this.records.transaction(() => {
      const record = this.records.require(input.id);
      requireThat(
        record.revision === input.revision && Boolean(record.archivedAt),
        'VERSION_CONFLICT',
        '通知状态已变化，请刷新后核对。',
        409,
      );
      const restored = this.records.save({ ...record, archivedAt: null }, input.revision);
      this.records.audit({
        operation: 'notification.retention.restore',
        actor: 'human',
        id: record.id,
      });
      return restored;
    });
  }
}
