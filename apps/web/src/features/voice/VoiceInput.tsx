import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n, useLanguageLocale } from '../../shared/i18n.tsx';
import { createDictation, recognitionFactory, type DictationPhase } from './dictation.ts';
import { voiceErrorCopy } from './error-copy.ts';
import './voice-button.css';

type Props = {
  disabled: boolean;
  onAccept: (text: string) => void;
  onActive?: (active: boolean) => void;
  inputId?: string;
};
const active = (phase: DictationPhase): boolean =>
  phase === 'STARTING' || phase === 'LISTENING' || phase === 'STOPPING';

export function VoiceInput({
  disabled,
  onAccept,
  onActive,
  inputId = 'message',
}: Props): ReactNode {
  const t = useI18n();
  const locale = useLanguageLocale();
  const [phase, setPhase] = useState<DictationPhase>('IDLE');
  const [error, setError] = useState('');
  const control = useRef<ReturnType<typeof createDictation> | null>(null);
  // An in-flight turn must append to the latest edited question, never to a captured snapshot.
  const current = useRef({ onAccept, onActive, disabled });
  useLayoutEffect(() => {
    current.current = { onAccept, onActive, disabled };
  }, [onAccept, onActive, disabled]);
  useLayoutEffect(() => {
    const factory = recognitionFactory(window);
    if (!factory) return;
    const instance = createDictation(factory, (state) => {
      const target = current.current;
      setPhase(state.phase);
      target.onActive?.(active(state.phase));
      setError(state.error);
      if (state.phase !== 'FINAL' || target.disabled || document.hidden) return;
      try {
        target.onAccept(state.text);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : '语音结果无效。');
      }
    });
    control.current = instance;
    const cancel = (): void => instance.cancel();
    const hidden = (): void => {
      if (document.hidden) cancel();
    };
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', cancel);
      instance.dispose();
      control.current = null;
      current.current.onActive?.(false);
    };
  }, []);
  useEffect(() => {
    if (disabled) control.current?.cancel();
  }, [disabled]);
  const listening = active(phase);
  const name = listening ? t('停止语音输入') : t('开始语音输入');
  function toggle(): void {
    if (disabled || document.hidden) return;
    if (listening) {
      control.current?.stop();
      return;
    }
    if (!control.current) {
      document.getElementById(inputId)?.focus();
      setError('请用键盘听写。');
      return;
    }
    // Keep this call synchronous with the user gesture, including on iOS.
    control.current.start(locale === 'en' ? 'en-US' : locale);
  }
  return (
    <div className="voice-inline">
      <button
        type="button"
        className="voice-mic"
        data-feature-target="voice"
        aria-label={name}
        title={name}
        aria-pressed={listening}
        aria-controls={inputId}
        disabled={disabled || phase === 'STOPPING'}
        onClick={toggle}
      >
        {listening ? (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="8.3" y="2" width="7.4" height="13" rx="3.7" />
            <path d="M5 10.5v.8a7 7 0 0 0 14 0v-.8M12 18.5V22M9.2 22h5.6" />
          </svg>
        )}
      </button>
      {listening && (
        <span className="voice-note" role="status">
          {phase === 'STOPPING'
            ? t('正在识别…')
            : phase === 'LISTENING'
              ? t('正在听…')
              : t('正在启动…')}
        </span>
      )}
      {error && (
        <span className="voice-note" role="alert">
          {voiceErrorCopy(error, t)}
        </span>
      )}
    </div>
  );
}
