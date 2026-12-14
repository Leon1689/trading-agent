import { voiceErrorCopy } from './error-copy.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { startReading } from './read-aloud.ts';

export function ReadAloud({ text, disabled }: { text: string; disabled: boolean }): ReactNode {
  const t = useI18n();
  const [consent, setConsent] = useState(false);
  const [language, setLanguage] = useState('zh-CN');
  const [state, setState] = useState('IDLE');
  const [error, setError] = useState('');
  const stop = useRef<(() => void) | null>(null);
  const current = useRef(true);
  const supported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window;
  useEffect(() => {
    current.current = true;
    const leave = (): void => {
      stop.current?.();
      setConsent(false);
    };
    const hidden = (): void => {
      if (document.hidden) leave();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', leave);
    return () => {
      current.current = false;
      stop.current?.();
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', leave);
    };
  }, []);
  useEffect(() => {
    stop.current?.();
    setState('IDLE');
    setConsent(false);
    setError('');
  }, [text, disabled]);
  return (
    <details
      className="voice-panel"
      onToggle={(event) => {
        if (!event.currentTarget.open) {
          stop.current?.();
          setConsent(false);
        }
      }}
    >
      <summary>{t('朗读这条消息')}</summary>
      <p className="fine-print">
        {t(
          '仅朗读所选消息。浏览器或系统语音可能使用在线服务，含账户信息时请先核对；不会自动朗读或执行交易。',
        )}
      </p>
      {!supported && <p role="status">{t('当前浏览器不支持朗读，请阅读或复制文字。')}</p>}
      <label className="check">
        <input
          type="checkbox"
          checked={consent}
          disabled={disabled || !supported}
          onChange={(event) => {
            setConsent(event.target.checked);
            if (!event.target.checked) stop.current?.();
          }}
        />
        {t('本次允许浏览器或系统朗读这条消息')}
      </label>
      <label>
        {t('朗读语言')}
        <select
          value={language}
          onChange={(event) => {
            stop.current?.();
            setLanguage(event.target.value);
          }}
        >
          <option value="zh-CN">{t('简体中文')}</option>
          <option value="zh-TW">{t('繁體中文')}</option>
          <option value="en-US">English</option>
        </select>
      </label>
      <div className="actions">
        <button
          type="button"
          disabled={!supported || !consent || disabled || state === 'READING'}
          onClick={() => {
            setError('');
            try {
              const utterance = new SpeechSynthesisUtterance(text);
              utterance.lang = language;
              utterance.rate = 1;
              stop.current = startReading(window.speechSynthesis, utterance, (next) => {
                if (!current.current) return;
                setState(next);
                if (next !== 'READING') setConsent(false);
              });
            } catch (failure) {
              setConsent(false);
              setError(failure instanceof Error ? failure.message : '无法启动朗读。');
            }
          }}
        >
          {t('开始朗读')}
        </button>
        <button type="button" disabled={state !== 'READING'} onClick={() => stop.current?.()}>
          {t('停止朗读')}
        </button>
      </div>
      <span role="status">
        {state === 'READING'
          ? t('正在朗读…')
          : state === 'FINISHED'
            ? t('朗读完成')
            : state === 'STOPPED'
              ? t('朗读已停止')
              : ''}
      </span>
      {(error || state === 'ERROR') && (
        <p role="alert">{error ? voiceErrorCopy(error, t) : t('浏览器朗读失败，请使用文字。')}</p>
      )}
    </details>
  );
}
