import { DisplayInstant } from '../../shared/DisplayInstant.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ResearchMemoryBookSchema } from '../../../../../packages/contracts/src/research-memory.ts';
import type { ResearchMemoryBook } from '../../../../../packages/contracts/src/research-memory.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';

type Entry = ResearchMemoryBook['entries'][number];
interface Props {
  client: ApiClient;
  allowed: boolean;
  busy: boolean;
  selectedRevision: number | null;
  onSelect(revision: number | null): void;
}

export function PreferenceSelection({
  revision,
  onRemove,
}: {
  revision: number;
  onRemove: () => void;
}): ReactNode {
  const t = useI18n();
  return (
    <aside className="review-attachment memory-selection">
      <strong role="status">{t('将发送本轮偏好 · 库版本 {revision}', { revision })}</strong>
      <button type="button" onClick={onRemove}>
        {t('移除本轮偏好')}
      </button>
    </aside>
  );
}
export function ResearchMemory(props: Props): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section className="research-memory" aria-label={t('跨会话偏好记忆')}>
      <button
        type="button"
        data-feature-target="memory"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? t('收起跨会话偏好') : t('管理跨会话偏好')}
      </button>
      {open &&
        (props.allowed ? (
          <MemoryEditor {...props} />
        ) : (
          <p className="notice">{t('请先在本轮权限中允许“私人研究与策略”。偏好内容尚未读取。')}</p>
        ))}
    </section>
  );
}
function MemoryEditor({ client, busy, selectedRevision, onSelect }: Props): ReactNode {
  const t = useI18n();
  const categories: Readonly<Record<Entry['category'], string>> = {
    OUTPUT: t('表达偏好'),
    RESEARCH: t('研究习惯'),
    WHEEL: t('Wheel 关注点'),
    RISK: t('风险偏好'),
  };
  const [book, setBook] = useState<ResearchMemoryBook | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [deleting, setDeleting] = useState<Entry | null>(null);
  const mutation = useRef<AbortController | null>(null);
  useEffect(() => () => mutation.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    setPending(true);
    setError(null);
    void client
      .write(
        '/api/research-memory/read',
        { allowedScopes: ['portfolio'] },
        ResearchMemoryBookSchema,
        'POST',
        controller.signal,
      )
      .then((value) => {
        if (!controller.signal.aborted) setBook(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [client, reload]);
  async function change(path: string, input: object, method = 'POST'): Promise<void> {
    const controller = new AbortController();
    mutation.current?.abort();
    mutation.current = controller;
    onSelect(null);
    setPending(true);
    setError(null);
    try {
      const value = await client.write(
        path,
        { ...input, allowedScopes: ['portfolio'] },
        ResearchMemoryBookSchema,
        method,
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setBook(value);
        setEditing(null);
        setDeleting(null);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!book) return;
    const form = new FormData(event.currentTarget);
    void change(
      '/api/research-memory/entries' + (editing ? '/' + encodeURIComponent(editing.id) : ''),
      {
        revision: book.revision,
        category: String(form.get('category')),
        text: String(form.get('preferenceText')),
        sourceNote: String(form.get('sourceNote')),
      },
      editing ? 'PATCH' : 'POST',
    );
  }
  const disabled = busy || pending;
  return (
    <div className="panel memory-editor">
      <h3>{t('由你维护的偏好')}</h3>
      <p className="fine-print">
        {t('仅发送所选版本的类别、偏好文字和版本号。来源备注、保存时间和条目标识留在本机。')}
      </p>
      <p className="fine-print">
        {t(
          '保存只影响本机偏好库。每轮发送前单独选择使用；当前明确指令优先，偏好不授予交易权限，也不自动设定资金或风险参数。内容会在你选择使用的轮次发送给已配置模型，请勿保存密钥。',
        )}
      </p>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          onSelect(null);
          setEditing(null);
          setDeleting(null);
          setReload((value) => value + 1);
        }}
      >
        {t('刷新偏好库')}
      </button>
      {pending && <p role="status">{t('正在读取或保存偏好…')}</p>}
      <ErrorNotice error={error} />
      {book && (
        <>
          <label className="check">
            <input
              type="checkbox"
              disabled={disabled || book.entries.length === 0}
              checked={selectedRevision === book.revision}
              onChange={(event) => onSelect(event.target.checked ? book.revision : null)}
            />
            {t('本轮使用已查看的偏好（库版本 {revision}，{count} 条）', {
              revision: book.revision,
              count: book.entries.length,
            })}
          </label>
          <p className="fine-print">
            {t(
              '提交后选择自动清除；库内容变化需要重新查看。以前的会话可能已包含旧偏好，删除本库条目不抹去原始会话或模型答复。',
            )}
          </p>
          {book.entries.length === 0 && <p>{t('尚未保存偏好；不会自动从聊天推测或写入。')}</p>}
          <ul className="memory-list">
            {book.entries.map((entry) => (
              <li key={entry.id}>
                <strong>
                  {categories[entry.category]} · v{entry.version}
                </strong>
                <p>{entry.text}</p>
                <p className="fine-print">
                  {t('来源：用户明确录入 ·')}
                  {entry.source.note}
                  <br />
                  {t('更新时间：')}
                  <DisplayInstant value={entry.updatedAt} />
                </p>
                <div className="actions">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      onSelect(null);
                      setEditing(entry);
                      setDeleting(null);
                    }}
                  >
                    {t('编辑此条偏好')}
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      onSelect(null);
                      setDeleting(entry);
                      setEditing(null);
                    }}
                  >
                    {t('删除此条偏好')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {deleting && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void change(
                  '/api/research-memory/entries/' + encodeURIComponent(deleting.id) + '/remove',
                  { revision: book.revision, confirmed: true },
                );
              }}
            >
              <p>{t('删除后，新轮次不会再从偏好库取用此条；已发送历史和备份仍保留。')}</p>
              <label className="check">
                <input type="checkbox" required name="confirmMemoryDelete" />
                {t('我确认从偏好库删除这条内容')}
              </label>
              <button type="submit" disabled={disabled}>
                {t('确认删除偏好')}
              </button>
              <button type="button" disabled={disabled} onClick={() => setDeleting(null)}>
                {t('保留此条')}
              </button>
            </form>
          )}
          <form key={String(book.revision) + ':' + (editing?.id ?? 'new')} onSubmit={save}>
            <h4>{editing ? t('修改偏好，保存为新版本') : t('添加偏好')}</h4>
            <label>
              {t('类别')}
              <select name="category" defaultValue={editing?.category ?? 'RESEARCH'}>
                {Object.entries(categories).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('偏好内容')}
              <textarea
                name="preferenceText"
                required
                maxLength={1000}
                defaultValue={editing?.text ?? ''}
                placeholder={t('例如：解释期权时先列出单位和数据日期。')}
              />
            </label>
            <label>
              {t('来源说明')}
              <input
                name="sourceNote"
                required
                maxLength={250}
                defaultValue={editing?.source.note ?? ''}
                placeholder={t('由我明确填写，例如当前研究习惯')}
              />
            </label>
            <div className="actions">
              <button type="submit" disabled={disabled}>
                {t('保存偏好')}
              </button>
              {editing && (
                <button type="button" disabled={disabled} onClick={() => setEditing(null)}>
                  {t('取消修改')}
                </button>
              )}
            </div>
          </form>
        </>
      )}
    </div>
  );
}
