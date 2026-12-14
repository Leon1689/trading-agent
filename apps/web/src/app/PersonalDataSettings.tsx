import { useI18n } from '../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  PersonalDataPreviewSchema,
  PersonalDataExportSchema,
  PersonalDataClearSchema,
} from '../../../../packages/contracts/src/personal-data.ts';
import type {
  PersonalDataCategory,
  PersonalDataPreview,
} from '../../../../packages/contracts/src/personal-data.ts';
import type { ApiClient } from '../shared/api.ts';
import { ErrorNotice } from '../shared/ui.tsx';
import { downloadBlob } from '../shared/download.ts';

export function PersonalDataSettings({
  client,
  onCleared,
}: {
  client: ApiClient;
  onCleared(): Promise<void>;
}): ReactNode {
  const t = useI18n();
  const choices: ReadonlyArray<{ category: PersonalDataCategory; label: string; after: string }> = [
    {
      category: 'PROFILE',
      label: t('显示名与研究简介'),
      after: t('显示名恢复“个人研究者”，简介清空'),
    },
    { category: 'DISPLAY', label: t('语言与时区偏好'), after: t('恢复简体中文和Asia/Shanghai') },
    {
      category: 'RESEARCH_MEMORY',
      label: t('跨会话研究偏好'),
      after: t('清空偏好条目，旧选择版本失效'),
    },
  ];

  const [selected, setSelected] = useState<PersonalDataCategory[]>([]);
  const [allowed, setAllowed] = useState(false);
  const [action, setAction] = useState<'EXPORT' | 'CLEAR'>('EXPORT');
  const [preview, setPreview] = useState<PersonalDataPreview | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const scopes = allowed ? ['portfolio'] : [];
  function invalidate(): void {
    setPreview(null);
    setMessage('');
    setError(null);
  }
  async function prepare(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setPreview(null);
    setMessage('');
    try {
      const value = await client.write(
        '/api/human/personal-data/preview',
        { categories: selected, action, allowedScopes: scopes },
        PersonalDataPreviewSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setPreview(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function confirm(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!preview || new FormData(event.currentTarget).get('reviewed') !== 'on') return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    const input = {
      id: preview.id,
      digest: preview.digest,
      humanReviewed: true,
      allowedScopes: scopes,
    };
    try {
      if (preview.action === 'EXPORT') {
        const value = await client.write(
          '/api/human/personal-data/export',
          input,
          PersonalDataExportSchema,
          'POST',
          controller.signal,
        );
        if (controller.signal.aborted) return;
        downloadBlob(
          new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }),
          'trading-agent-personal-fields.json',
        );
        setMessage(
          t(
            '已生成所选字段的JSON文件。文件含私人资料，请在下载位置核对；不包含账本和完整应用备份。',
          ),
        );
      } else {
        await client.write(
          '/api/human/personal-data/clear',
          input,
          PersonalDataClearSchema,
          'POST',
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setMessage(
          t('所选个人字段已清除或恢复默认；账本、订单、审计、备份和已发送的对话内容保留。'),
        );
        setPreview(null);
        await onCleared();
      }
      setPreview(null);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure);
        setPreview(null);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <details className="personal-data-settings">
      <summary>{t('导出或清除个人字段')}</summary>
      <p>
        {t(
          '选择本页管理的字段，先预览影响，再由本人确认。这里不会删除账本、交易审计、对话、文件、连接配置或备份，也不会撤回已发送给模型的内容。对话和附件可在各自工作区导出。',
        )}
      </p>
      <ErrorNotice error={error} />
      {message && <p role="status">{message}</p>}
      <form
        aria-label={t('个人字段操作范围')}
        onSubmit={(event) => {
          void prepare(event);
        }}
      >
        <fieldset disabled={busy}>
          <legend>{t('选择范围')}</legend>
          {choices.map((item) => (
            <label className="check" key={item.category}>
              <input
                type="checkbox"
                name="category"
                value={item.category}
                checked={selected.includes(item.category)}
                onChange={(event) => {
                  invalidate();
                  setSelected(
                    event.target.checked
                      ? [...selected, item.category]
                      : selected.filter((value) => value !== item.category),
                  );
                }}
              />
              {item.label} {t('· 清除后：')}
              {item.after}
            </label>
          ))}
          {selected.includes('RESEARCH_MEMORY') && (
            <label className="check">
              <input
                type="checkbox"
                checked={allowed}
                onChange={(event) => {
                  invalidate();
                  setAllowed(event.target.checked);
                }}
              />
              {t('允许本次读取私人研究偏好，仅用于本页选择的操作')}
            </label>
          )}
          <label>
            {t('操作')}
            <select
              name="personalDataAction"
              value={action}
              onChange={(event) => {
                invalidate();
                setAction(event.target.value === 'CLEAR' ? 'CLEAR' : 'EXPORT');
              }}
            >
              <option value="EXPORT">{t('导出所选字段')}</option>
              <option value="CLEAR">{t('清除所选字段')}</option>
            </select>
          </label>
          <button
            disabled={selected.length === 0 || (selected.includes('RESEARCH_MEMORY') && !allowed)}
          >
            {action === 'EXPORT' ? t('预览导出范围') : t('预览清除影响')}
          </button>
        </fieldset>
      </form>
      {preview && (
        <section aria-label={t('个人字段操作预览')}>
          <h4>{preview.action === 'CLEAR' ? t('清除影响预览') : t('导出范围预览')}</h4>
          <ul>
            {preview.items.map((item) => (
              <li key={item.category}>
                {choices.find((choice) => choice.category === item.category)?.label} · {item.count}{' '}
                {t('条记录 · 版本')}
                {item.revision}
                {preview.action === 'CLEAR' &&
                  ` · ${choices.find((choice) => choice.category === item.category)?.after}`}
              </li>
            ))}
          </ul>
          <p>{t('以下数据保留，不在本次操作范围：')}</p>
          <ul>
            {preview.retained.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p>
            {t('预览有效至')}
            {preview.expiresAt}
            {t('；数据改变后必须重新预览。清除不会擦除备份或已有审计。')}
          </p>
          <form
            key={preview.id}
            onSubmit={(event) => {
              void confirm(event);
            }}
          >
            <label className="check">
              <input name="reviewed" type="checkbox" required disabled={busy} />
              {t('我已核对所选字段、保留数据和影响')}
            </label>
            <button disabled={busy}>
              {preview.action === 'EXPORT' ? t('确认并下载所选字段') : t('人工确认清除所选字段')}
            </button>
          </form>
        </section>
      )}
    </details>
  );
}
