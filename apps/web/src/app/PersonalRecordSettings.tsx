import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  PersonalRecordKindSchema,
  PersonalRecordPageSchema,
  PersonalRecordPreviewSchema,
  PersonalRecordExportSchema,
  PersonalRecordRemovalSchema,
} from '../../../../packages/contracts/src/personal-records.ts';
import type {
  PersonalRecordKind,
  PersonalRecordPage,
  PersonalRecordPreview,
  PersonalRecordRemoval,
} from '../../../../packages/contracts/src/personal-records.ts';
import type { ApiClient } from '../shared/api.ts';
import { ErrorNotice } from '../shared/ui.tsx';
import { downloadBlob } from '../shared/download.ts';
import { useI18n } from '../shared/i18n.tsx';
type Props = { client: ApiClient; onRemoved?: (row: PersonalRecordRemoval) => void };
const endpoint = '/api/human/personal-records/';
function RecordPanel({ client, onRemoved, kind }: { kind: PersonalRecordKind } & Props): ReactNode {
  const t = useI18n();
  const [allowed, setAllowed] = useState(false);
  const [page, setPage] = useState<PersonalRecordPage | null>(null);
  const [preview, setPreview] = useState<PersonalRecordPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<unknown>(null);
  const pending = useRef<AbortController | null>(null);
  const review = useRef<HTMLElement | null>(null);
  const allowedScopes = [kind === 'FILE' ? 'files' : 'portfolio'];
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (preview) review.current?.focus();
  }, [preview]);
  function reset(): void {
    setMessage('');
    setError(null);
    setPreview(null);
  }
  async function run(action: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (busy || !allowed) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    reset();
    try {
      await action(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure);
        setPage(null);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function list(offset: number): Promise<void> {
    await run(async (signal) => {
      setPage(null);
      const value = await client.write(
        endpoint + 'query',
        { kind, offset, allowedScopes },
        PersonalRecordPageSchema,
        'POST',
        signal,
      );
      if (!signal.aborted && value.kind === kind && value.offset === offset) setPage(value);
    });
  }
  async function show(
    action: PersonalRecordPreview['action'],
    row: PersonalRecordPage['items'][number],
  ): Promise<void> {
    await run(async (signal) => {
      const { id, revision } = row;
      const data = await client.write(
        endpoint + 'preview',
        { kind, action, id, revision, allowedScopes },
        PersonalRecordPreviewSchema,
        'POST',
        signal,
      );
      if (
        !signal.aborted &&
        data.kind === kind &&
        data.id === id &&
        data.action === action &&
        data.revision === revision
      )
        setPreview(data);
    });
  }
  function confirm(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!preview?.ticket || new FormData(event.currentTarget).get('reviewed') !== 'on') return;
    const { id, action, revision, ticket } = preview;
    const input = { kind, id, revision, action, ticket, humanReviewed: true, allowedScopes };
    void run(async (signal) => {
      if (action === 'EXPORT') {
        const data = await client.write(
          endpoint + 'export',
          input,
          PersonalRecordExportSchema,
          'POST',
          signal,
        );
        if (
          signal.aborted ||
          data.record.kind !== kind ||
          data.record.id !== id ||
          data.record.revision !== revision
        )
          return;
        downloadBlob(
          new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
          'trading-agent-' + kind.toLowerCase() + '.json',
        );
        setMessage(t('已生成这条记录的 JSON 文件，请在下载位置核对并妥善保管。'));
      } else {
        const removed = await client.write(
          endpoint + 'remove',
          input,
          PersonalRecordRemovalSchema,
          'POST',
          signal,
        );
        if (
          signal.aborted ||
          removed.kind !== kind ||
          removed.id !== id ||
          removed.revision !== revision
        )
          return;
        setPage(null);
        setAllowed(false);
        setMessage(t('已移除所选记录，账本、订单、审计和备份均保留。其他窗口请刷新后核对。'));
        onRemoved?.(removed);
      }
    });
  }
  const impact = {
    CHAT: t('仅删除回收站内独立的本地对话及其消息，删除后无法从回收站恢复。'),
    FILE: t('删除这份本地资料及其解析结果，外部原件和已保存的其他副本保留。'),
    WATCHLIST: t('从研究收藏中移除并清空标题，保留来源标识和版本以防旧操作覆盖。'),
  };
  const blockers = {
    BUSY: t('对话仍在运行，请等本轮结束。'),
    TRASH_FIRST: t('先在对话页移到回收站，再回来预览。'),
    LINKED: t('其他记录或业务事件仍引用此项，已阻止删除。'),
    NATIVE: t('此对话含原生会话记录，保留原有历史。'),
    UNMANAGED: t('来源标识无法核实，保留原记录。'),
  };
  return (
    <div>
      <label className="check">
        <input
          type="checkbox"
          name="recordAccess"
          checked={allowed}
          disabled={busy}
          onChange={(e) => {
            reset();
            setPage(null);
            setAllowed(e.target.checked);
          }}
        />
        {kind === 'FILE'
          ? t('允许本人查看本地资料及附件，仅用于此处管理')
          : kind === 'CHAT'
            ? t('允许本人查看对话原文，内容可能包含历史账户数据')
            : t('允许本人查看私人研究收藏')}
      </label>
      <button type="button" disabled={!allowed || busy} onClick={() => void list(0)}>
        {t('查看本地记录')}
      </button>
      {busy && <p role="status">{t('正在核对本地记录…')}</p>}
      {message && <p role="status">{message}</p>}
      <ErrorNotice error={error} />
      {page && (
        <>
          <ol start={page.offset + 1}>
            {page.items.map((row) => (
              <li key={row.id}>
                <strong>{row.label || t('未命名记录')}</strong>
                {row.trashed && ' · ' + t('回收站')}
                <p className="fine-print">
                  {row.updatedAt} · {t('版本')} {row.revision}
                </p>
                <div className="actions">
                  <button type="button" disabled={busy} onClick={() => void show('EXPORT', row)}>
                    {t('预览单条导出')}
                  </button>
                  <button type="button" disabled={busy} onClick={() => void show('REMOVE', row)}>
                    {t('预览移除影响')}
                  </button>
                </div>
              </li>
            ))}
          </ol>
          {page.items.length === 0 && <p>{t('本页没有记录。')}</p>}
          {(page.hasMore || page.offset > 0) && (
            <div className="actions">
              <button
                type="button"
                disabled={busy || page.offset === 0}
                onClick={() => void list(Math.max(0, page.offset - 10))}
              >
                {t('上一页')}
              </button>
              <button
                type="button"
                disabled={busy || !page.hasMore}
                onClick={() => void list(page.offset + 10)}
              >
                {t('下一页')}
              </button>
            </div>
          )}
        </>
      )}
      {preview && (
        <section ref={review} tabIndex={-1} aria-label={t('逐条操作预览')}>
          <h4>{preview.action === 'REMOVE' ? t('移除影响') : t('导出内容')}</h4>
          <p>
            <strong>{preview.label || t('未命名记录')}</strong> · {t('版本')} {preview.revision}
          </p>
          <p className="fine-print">
            {preview.id} · {preview.updatedAt}
          </p>
          {preview.action === 'EXPORT' ? (
            <p>
              {t(
                '仅下载此记录的 JSON，对话包含标题与正文，资料包含原文或 Base64，收藏包含标题与来源。',
              )}
            </p>
          ) : (
            <>
              <p>{impact[kind]}</p>
              <p>
                {t(
                  '账本、订单、审计、策略、连接、原生历史和备份均保留。无法撤回已发送内容或安全擦除磁盘。',
                )}
              </p>
            </>
          )}
          {preview.blockers.map((reason) => (
            <p role="status" key={reason}>
              {blockers[reason]}
            </p>
          ))}
          {preview.ticket && (
            <form key={preview.ticket.nonce} onSubmit={confirm}>
              <p>
                {t('预览有效至')} {preview.ticket.expiresAt}
              </p>
              {preview.action === 'REMOVE' && kind !== 'CHAT' && (
                <p>{t('本页研究工具将重新加载，请先保存其中的草稿。')}</p>
              )}
              <label className="check">
                <input type="checkbox" name="reviewed" required />
                {t('我已核对这条记录、操作和影响')}
              </label>
              <div className="actions">
                <button type="submit" disabled={busy}>
                  {preview.action === 'EXPORT' ? t('确认下载此记录') : t('人工确认移除此记录')}
                </button>
                <button type="button" onClick={reset}>
                  {t('取消本次操作')}
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
export function PersonalRecordSettings({ client, onRemoved }: Props): ReactNode {
  const t = useI18n();
  const [kind, setKind] = useState<PersonalRecordKind>('CHAT');
  const [open, setOpen] = useState(false);
  return (
    <details className="personal-records" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('管理对话、附件和研究收藏')}</summary>
      <p>{t('一次只操作一条本地记录。关闭此栏或切换范围会清空预览，已确认的操作请刷新核对。')}</p>
      <label>
        {t('记录范围')}
        <select
          name="personalRecordKind"
          value={kind}
          onChange={(event) => setKind(PersonalRecordKindSchema.parse(event.target.value))}
        >
          <option value="CHAT">{t('对话与回收站')}</option>
          <option value="FILE">{t('本地资料与附件')}</option>
          <option value="WATCHLIST">{t('研究收藏')}</option>
        </select>
      </label>
      {open && <RecordPanel key={kind} kind={kind} client={client} onRemoved={onRemoved} />}
    </details>
  );
}
