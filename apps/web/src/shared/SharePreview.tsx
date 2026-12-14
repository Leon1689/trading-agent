import { useI18n } from './i18n.tsx';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { z } from 'zod';
import { JsonObjectSchema } from '../../../../packages/contracts/src/api.ts';
import type { ApiClient } from './api.ts';
import { ErrorNotice } from './ui.tsx';
import { display } from './models.ts';

const previewSchema = z.object({
  sourceType: z.enum(['chat', 'file']),
  sourceId: z.string(),
  sourceRevision: z.number(),
  expiresInHours: z.number(),
  title: z.string(),
  content: z.string(),
  previewHash: z.string(),
  redaction: z.string(),
  removed: z.object({ accountIdentifiers: z.number(), credentialLines: z.number() }),
});
const shareSchema = z.object({
  id: z.string(),
  revision: z.number(),
  urlPath: z.string().regex(/^\/share\/[A-Za-z0-9_-]{43}$/),
  expiresAt: z.string(),
});
export function SharePreview({
  client,
  sourceType,
  sourceId,
}: {
  client: ApiClient;
  sourceType: 'chat' | 'file';
  sourceId: string;
}): ReactNode {
  const t = useI18n();
  const [preview, setPreview] = useState<z.infer<typeof previewSchema> | null>(null);
  const [created, setCreated] = useState<z.infer<typeof shareSchema> | null>(null);
  const [existing, setExisting] = useState<z.infer<typeof JsonObjectSchema>[]>([]);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function perform(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function load(): Promise<void> {
    setExisting(
      (await client.get('/api/shares', z.array(JsonObjectSchema))).filter(
        (item) => item.sourceType === sourceType && item.sourceId === sourceId,
      ),
    );
  }
  async function inspect(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const hours = Number(new FormData(event.currentTarget).get('hours'));
    setAccepted(false);
    setPreview(null);
    setCreated(null);
    await perform(async () =>
      setPreview(
        await client.write(
          '/api/shares/preview',
          { sourceType, sourceId, expiresInHours: hours },
          previewSchema,
        ),
      ),
    );
  }
  return (
    <details className="share-panel">
      <summary>{t('预览并管理本机分享')}</summary>
      <p className="fine-print">
        {t(
          '默认私有。新链接只分享下面核对过的文本快照，在本机应用运行时可用，不是公网发布。自动处理只覆盖账户ID与匹配凭据格式的行，其余内容需要你核对。',
        )}
      </p>
      <ErrorNotice error={error} />
      <form
        onSubmit={(event) => {
          void inspect(event);
        }}
      >
        <label>
          {t('链接有效期')}
          <select name="hours" required defaultValue="">
            <option value="">{t('请明确选择')}</option>
            <option value="1">{t('1小时')}</option>
            <option value="24">{t('24小时')}</option>
            <option value="168">{t('7天')}</option>
          </select>
        </label>
        <button type="submit" disabled={busy}>
          {t('预览准确分享内容')}
        </button>
      </form>
      {preview && (
        <section>
          <h4>{preview.title}</h4>
          <p>
            {t('源版本 {revision} · 隐藏账户ID {accounts} 处、凭据格式 {lines} 行。', {
              revision: preview.sourceRevision,
              accounts: preview.removed.accountIdentifiers,
              lines: preview.removed.credentialLines,
            })}
          </p>
          <pre className="document-preview">{preview.content}</pre>
          <label className="check">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
              disabled={busy}
            />
            {t('我已检查以上完整文本，明确允许创建这个限时本机链接')}
          </label>
          <button
            type="button"
            disabled={busy || !accepted || created !== null}
            onClick={() => {
              void perform(async () => {
                const value = await client.write(
                  '/api/shares',
                  {
                    sourceType: preview.sourceType,
                    sourceId: preview.sourceId,
                    sourceRevision: preview.sourceRevision,
                    expiresInHours: preview.expiresInHours,
                    previewHash: preview.previewHash,
                    accepted: true,
                  },
                  shareSchema,
                );
                setCreated(value);
                setAccepted(false);
                await load();
              });
            }}
          >
            {t('创建已核对的分享链接')}
          </button>
        </section>
      )}
      {created && (
        <section>
          <label>
            {t('本机分享链接')}
            <input readOnly value={new URL(created.urlPath, window.location.origin).href} />
          </label>
          <p>
            {t('到期')}
            {created.expiresAt}
          </p>
          <button
            type="button"
            onClick={() => {
              void perform(() =>
                navigator.clipboard.writeText(
                  new URL(created.urlPath, window.location.origin).href,
                ),
              );
            }}
          >
            {t('复制本机分享链接')}
          </button>
        </section>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void perform(load);
        }}
      >
        {t('查看此前分享记录')}
      </button>
      <ul className="library-list">
        {existing.map((item, index) => (
          <li key={String(item.id ?? index)}>
            {display(item.title)} · {item.revoked === true ? t('已撤销') : t('有效期至')}{' '}
            {display(item.expiresAt)}
            {item.revoked !== true &&
              typeof item.id === 'string' &&
              typeof item.revision === 'number' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void perform(async () => {
                      await client.write(
                        `/api/shares/${encodeURIComponent(String(item.id))}/revoke`,
                        { revision: item.revision },
                        JsonObjectSchema,
                      );
                      if (created?.id === item.id) setCreated(null);
                      await load();
                    });
                  }}
                >
                  {t('撤销此链接')}
                </button>
              )}
          </li>
        ))}
      </ul>
    </details>
  );
}
