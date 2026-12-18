import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../shared/i18n.tsx';
import { VoiceInput } from '../features/voice/VoiceInput.tsx';
import { appendDictation } from '../features/voice/dictation.ts';
import { SymbolIcon } from './shell.tsx';
import { AgentMark } from '../shared/AgentMark.tsx';

export function Welcome(): ReactNode {
  const t = useI18n();
  return (
    <div className="start">
      <AgentMark />
      <h1>{t('今天想研究什么？')}</h1>
    </div>
  );
}

export function Starters({ onPick }: { onPick: (value: string) => void }): ReactNode {
  const t = useI18n();
  return (
    <div className="prompts" role="group" aria-label={t('示例问题')}>
      <button
        className="prompt"
        type="button"
        onClick={() => onPick(t('帮我查苹果最近的年报，对比营收和经营现金流，附原文链接。'))}
      >
        <SymbolIcon name="report" />
        {t('查财报')}
      </button>
      <button
        className="prompt"
        type="button"
        onClick={() => onPick(t('帮我查苹果最近的公告，列出重要变化和原文出处。'))}
      >
        <SymbolIcon name="news" />
        {t('看公告')}
      </button>
      <button
        className="prompt"
        type="button"
        onClick={() => onPick(t('怎样把收到的权利金和买入长期期权的支出一起计入个人持股成本？'))}
      >
        <SymbolIcon name="cost" />
        {t('算成本')}
      </button>
    </div>
  );
}
export function QuestionBox({
  value,
  update,
  disabled = false,
  canSend = false,
  send,
  children,
}: {
  children?: ReactNode;
  value: string;
  update: (value: string) => void;
  disabled?: boolean;
  canSend?: boolean;
  send?: () => void;
}): ReactNode {
  const t = useI18n();
  const [dictating, setDictating] = useState(false);
  const [copy, setCopy] = useState<{ value: string; ok: boolean } | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const max = send ? 8000 : 20000;
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    // Use line count rather than inline CSS, so a strict CSP works on both sites.
    el.rows = 1;
    const style = getComputedStyle(el);
    const height = el.scrollHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    el.rows = Math.min(6, Math.max(1, Math.ceil((height - 1) / parseFloat(style.lineHeight))));
    el.scrollTop = el.scrollHeight;
  }, [value]);
  function change(next: string): void {
    setCopy(null);
    update(next);
  }
  async function copyText(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopy({ value, ok: true });
    } catch {
      field.current?.focus();
      field.current?.select();
      setCopy({ value, ok: false });
    }
  }
  const copied = copy?.value === value ? copy : null;
  return (
    <div className="question-dock">
      {copied && !dictating && (
        <small role="status">{copied.ok ? t('已复制') : t('请长按文字复制。')}</small>
      )}
      <div className="question-bar" data-listening={dictating}>
        <textarea
          id="ask"
          ref={field}
          value={value}
          rows={1}
          autoComplete="off"
          spellCheck={false}
          maxLength={max}
          aria-label={t('输入问题')}
          placeholder={t('问点什么…')}
          onChange={(e) => change(e.target.value)}
        />
        <div className="question-actions">
          {!dictating && <div className="question-caption">{children}</div>}
          <VoiceInput
            inputId="ask"
            disabled={disabled}
            onActive={setDictating}
            onAccept={(text) => {
              const next = appendDictation(value, text);
              if (next.length > max)
                throw new Error(
                  send ? t('问题超过8000字符，请缩短。') : t('超过20000字符，请缩短问题。'),
                );
              change(next);
            }}
          />
          {!dictating &&
            (send ? (
              <button
                type="button"
                className="round-send"
                aria-label={t('发送给 DeepSeek')}
                disabled={!canSend || disabled || dictating || !value.trim()}
                onClick={send}
              >
                <SymbolIcon name="arrow" />
              </button>
            ) : (
              <button
                type="button"
                className="round-send"
                aria-label={t('复制问题')}
                disabled={disabled || !value.trim()}
                onClick={() => void copyText()}
              >
                <SymbolIcon name={copied?.ok ? 'check' : 'copy'} />
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}
