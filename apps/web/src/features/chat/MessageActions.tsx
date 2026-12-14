import { useI18n } from '../../shared/i18n.tsx';
import { ReadAloud } from '../voice/ReadAloud.tsx';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { JsonObjectSchema } from '../../../../../packages/contracts/src/api.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ChatSchema } from '../../shared/models.ts';
import type { Chat } from '../../shared/models.ts';
import { ErrorNotice } from '../../shared/ui.tsx';

export function MessageActions({
  client,
  chat,
  index,
  disabled,
  contextKey,
  onFork,
}: {
  client: ApiClient;
  chat: Chat;
  index: number;
  disabled: boolean;
  contextKey?: string;
  onFork(chat: Chat): Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const message = chat.messages[index];
  if (!message) return null;
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(message!.content);
      setNotice(t('已复制消息文本'));
    } catch (failure) {
      setError(failure);
    }
  }
  async function fork(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const replacement = String(new FormData(event.currentTarget).get('replacement') ?? '').trim();
      const branch = await client.write(
        `/api/chats/${encodeURIComponent(chat.id)}/fork`,
        {
          revision: chat.revision,
          messageIndex: index,
          replacement,
        },
        ChatSchema,
      );
      await onFork(branch);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function feedback(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
    if (!(submitter instanceof HTMLButtonElement) || !['good', 'bad'].includes(submitter.value))
      return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await client.write(
        `/api/chats/${encodeURIComponent(chat.id)}/feedback`,
        {
          chatRevision: chat.revision,
          messageIndex: index,
          rating: submitter.value,
          note: String(form.get('note') ?? '').trim(),
        },
        JsonObjectSchema,
      );
      setNotice(t('反馈已保存到本地；不会自动修改策略或下单。'));
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="message-actions">
      <button
        className="text-button"
        type="button"
        data-feature-target="actions"
        onClick={() => {
          void copy();
        }}
      >
        {t('复制消息')}
      </button>
      <ReadAloud
        key={`${contextKey ?? chat.id}:${index}`}
        text={message.content}
        disabled={disabled || busy}
      />
      {message.role === 'user' && (
        <details>
          <summary>{t('编辑问题并建立分支')}</summary>
          <form
            onSubmit={(event) => {
              void fork(event);
            }}
          >
            <label>
              {t('替换问题')}
              <textarea
                name="replacement"
                defaultValue={message.content}
                required
                maxLength={20000}
              />
            </label>
            <p className="fine-print">
              {t('保留原会话；安全恢复原生上下文后另建分支，编辑完成不会自动再次发送。')}
            </p>
            <button type="submit" disabled={disabled || busy}>
              {t('另建编辑分支')}
            </button>
          </form>
        </details>
      )}
      {message.role === 'assistant' && (
        <details>
          <summary>{t('评价或反馈')}</summary>
          <form
            onSubmit={(event) => {
              void feedback(event);
            }}
          >
            <label>
              {t('反馈说明（可选）')}
              <textarea name="note" maxLength={2000} />
            </label>
            <div className="actions">
              <button type="submit" value="good" disabled={disabled || busy}>
                {t('有帮助')}
              </button>
              <button type="submit" value="bad" disabled={disabled || busy}>
                {t('需要改进')}
              </button>
            </div>
          </form>
        </details>
      )}
      {notice && (
        <p role="status" className="fine-print">
          {notice}
        </p>
      )}
      <ErrorNotice error={error} />
    </div>
  );
}
