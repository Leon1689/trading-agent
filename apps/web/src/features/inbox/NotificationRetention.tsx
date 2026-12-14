import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import type { MessageValues } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  NotificationPolicySchema,
  RetentionPreviewSchema,
  RetentionApplyResultSchema,
  RetentionDaysSchema,
} from '../../../../../packages/contracts/src/notification-retention.ts';
import type {
  NotificationPolicy,
  RetentionPreview,
} from '../../../../../packages/contracts/src/notification-retention.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';

export function RetentionReview({
  preview,
  disabled,
  onApply,
}: {
  preview: RetentionPreview;
  disabled: boolean;
  onApply(): void;
}): ReactNode {
  const t = useI18n();
  return (
    <div className="retention-review">
      <p>
        {t('符合已保存规则：{total} 条已读通知；本批 {count} 条。', {
          total: preview.totalEligible,
          count: preview.items.length,
        })}
      </p>
      <p className="fine-print">
        {t(
          '以数据库最后变更时间计算，截止 {cutoff}；预览有效至 {expires}。时间均为 UTC。归档可恢复，不清除磁盘、备份或旧回答。',
          { cutoff: preview.cutoff ?? t('长期保留，无归档截止'), expires: preview.expiresAt },
        )}
      </p>
      {preview.items.length > 0 && (
        <>
          <details>
            <summary>{t('查看本批通知标识与版本')}</summary>
            <ul>
              {preview.items.map((item) => (
                <li key={item.id}>
                  <code>{item.id}</code> · v{item.revision} ·{' '}
                  {t('最后变更 {at}', { at: item.lastChangedAt })}
                </li>
              ))}
            </ul>
          </details>
          <button type="button" disabled={disabled} onClick={onApply}>
            {t('归档本批 {count} 条已读通知', { count: preview.items.length })}
          </button>
        </>
      )}
      {preview.hasMore && <p>{t('还有更多符合条件的通知；本批完成后需要重新预览并逐批归档。')}</p>}
    </div>
  );
}
export function NotificationRetention({
  client,
  onChanged,
}: {
  client: ApiClient;
  onChanged(): void;
}): ReactNode {
  const t = useI18n();
  const [policy, setPolicy] = useState<NotificationPolicy | null>(null);
  const [days, setDays] = useState('never');
  const [preview, setPreview] = useState<RetentionPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [message, setMessage] = useState<{ key: MessageKey; values?: MessageValues } | null>(null);
  const life = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    void client
      .get('/api/inbox/retention', NotificationPolicySchema, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          setPolicy(value);
          setDays(value.days === null ? 'never' : String(value.days));
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [client]);
  async function work(action: 'save' | 'preview' | 'archive'): Promise<void> {
    const controller = life.current;
    if (busy || !policy || !controller || controller.signal.aborted) return;
    const selected = preview;
    setBusy(true);
    setError(null);
    setMessage(null);
    setPreview(null);
    try {
      if (action === 'save') {
        const value = await client.write(
          '/api/inbox/retention',
          {
            revision: policy.revision,
            days: RetentionDaysSchema.parse(days === 'never' ? null : Number(days)),
          },
          NotificationPolicySchema,
          'PATCH',
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setPolicy(value);
          setMessage({ key: '规则已保存。尚未归档任何通知，请先预览。' });
        }
      } else if (action === 'preview') {
        const value = await client.get(
          '/api/inbox/retention/preview',
          RetentionPreviewSchema,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setPolicy({ revision: value.policyRevision, days: value.days });
          setDays(value.days === null ? 'never' : String(value.days));
          setPreview(value);
        }
      } else if (selected && selected.items.length) {
        const value = await client.write(
          '/api/inbox/retention/archive',
          {
            policyRevision: selected.policyRevision,
            preparedAt: selected.preparedAt,
            items: selected.items.map(({ id, revision }) => ({ id, revision })),
          },
          RetentionApplyResultSchema,
          'POST',
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setMessage({
            key: '已归档 {count} 条通知，可在已归档中恢复。',
            values: { count: value.archived },
          });
          onChanged();
        }
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <details className="notification-settings">
      <summary>{t('通知保留与恢复')}</summary>
      <p>
        {t(
          '默认长期保留。规则只用于手动归档已读通知，按最后变更时间计算整天；保存规则不会自动清理。未读通知始终保留在收件箱。',
        )}
      </p>
      <p className="fine-print">
        {t(
          '归档仅移出活动收件箱，可恢复。通知正文仍保留在本地数据库；订单、账本、审计不受影响，不是隐私擦除。',
        )}
      </p>
      <ErrorNotice error={error} />
      {message && <p role="status">{t(message.key, message.values)}</p>}
      {!policy && !error && <p role="status">{t('正在读取保留规则…')}</p>}
      {policy && (
        <>
          <label>
            {t('已读通知保留周期')}
            <select
              disabled={busy}
              value={days}
              onChange={(event) => {
                setDays(event.target.value);
                setPreview(null);
                setMessage(null);
              }}
            >
              <option value="never">{t('长期保留')}</option>
              {[7, 30, 90, 365].map((day) => (
                <option key={day} value={String(day)}>
                  {t('{count} 天', { count: day })}
                </option>
              ))}
            </select>
          </label>
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void work('save');
              }}
            >
              {t('保存保留规则')}
            </button>
            <button
              type="button"
              disabled={busy || days !== (policy.days === null ? 'never' : String(policy.days))}
              onClick={() => {
                void work('preview');
              }}
            >
              {t('预览已保存规则')}
            </button>
          </div>
        </>
      )}
      {preview && (
        <RetentionReview
          preview={preview}
          disabled={busy}
          onApply={() => {
            void work('archive');
          }}
        />
      )}
      {busy && <p role="status">{t('正在处理通知设置…')}</p>}
    </details>
  );
}
