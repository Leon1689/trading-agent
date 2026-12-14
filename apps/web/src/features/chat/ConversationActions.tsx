import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { JsonObjectSchema } from '../../../../../packages/contracts/src/api.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ChatSchema, display, document } from '../../shared/models.ts';
import type { Chat } from '../../shared/models.ts';
import { downloadFile } from '../../shared/download.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { SharePreview } from '../../shared/SharePreview.tsx';

export function NativeSessionSummary({
  native,
}: {
  native: Record<string, unknown> | null;
}): ReactNode {
  const t = useI18n();
  if (native === null)
    return <p>{t('尚无原生会话记录。未运行的会话不会因查看状态而创建历史。')}</p>;
  return (
    <p>
      {t('原生会话ID：')}
      {display(native.sessionId ?? document(native.session).id)}
      <br />
      {t('历史条目数：')}
      {display(native.entryCount)} {t('· 当前分支用户轮次：')}
      {display(native.userMessageCount)}
      <br />
      {t('来源：原生 SessionManager；这里不重写原始 JSONL。')}
    </p>
  );
}

export function ConversationActions({
  client,
  chat,
  disabled,
  onChange,
}: {
  client: ApiClient;
  chat: Chat;
  disabled: boolean;
  onChange(chat: Chat): Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [native, setNative] = useState<Record<string, unknown> | null | undefined>(undefined);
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
  async function trash(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (new FormData(event.currentTarget).get('confirmed') !== 'on') return;
    await perform(async () =>
      onChange(
        await client.write(
          `/api/chats/${encodeURIComponent(chat.id)}/trash`,
          { revision: chat.revision },
          ChatSchema,
        ),
      ),
    );
  }
  return (
    <details className="conversation-actions">
      <summary>{t('会话管理与原生记录')}</summary>
      <ErrorNotice error={error} />
      {chat.deleted === true ? (
        <>
          <p>{t('当前会话在回收站；原生记录、交易账本和审计证据仍保留。')}</p>
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => {
              void perform(async () =>
                onChange(
                  await client.write(
                    `/api/chats/${encodeURIComponent(chat.id)}/restore`,
                    { revision: chat.revision },
                    ChatSchema,
                  ),
                ),
              );
            }}
          >
            {t('从回收站恢复')}
          </button>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            void trash(event);
          }}
        >
          <p>{t('移入回收站后可恢复；不会级联删除订单、账本、成交或审计。')}</p>
          <label className="check">
            <input type="checkbox" name="confirmed" required />
            {t('我确认只将“')}
            {chat.title}
            {t('”移入回收站')}
          </label>
          <button type="submit" disabled={disabled || busy}>
            {t('移入回收站')}
          </button>
        </form>
      )}
      <div className="actions">
        <button
          type="button"
          disabled={disabled || busy}
          onClick={() => {
            void perform(async () =>
              setNative(
                await client.get(
                  `/api/chats/${encodeURIComponent(chat.id)}/native`,
                  JsonObjectSchema.nullable(),
                ),
              ),
            );
          }}
        >
          {t('查看原生会话状态')}
        </button>
        <button
          type="button"
          disabled={disabled || busy}
          onClick={() => {
            void perform(async () => {
              const file = await client.write(
                `/api/chats/${encodeURIComponent(chat.id)}/native-export`,
                {},
                JsonObjectSchema,
              );
              if (typeof file.name !== 'string' || typeof file.content !== 'string')
                throw new Error(t('原生导出内容无效。'));
              downloadFile({ name: file.name, content: file.content });
            });
          }}
        >
          {t('导出原生 JSONL')}
        </button>
      </div>
      {native !== undefined && <NativeSessionSummary native={native} />}
      {chat.deleted !== true && (
        <SharePreview
          key={`${chat.id}-${chat.revision}`}
          client={client}
          sourceType="chat"
          sourceId={chat.id}
        />
      )}
    </details>
  );
}
