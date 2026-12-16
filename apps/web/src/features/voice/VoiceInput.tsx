import { voiceErrorCopy } from './error-copy.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createDictation, recognitionFactory } from './dictation.ts';
import type { DictationState } from './dictation.ts';

export function VoiceInput({
  disabled,
  onAccept,
}: {
  disabled: boolean;
  onAccept(text: string): void;
}): ReactNode {
  const t = useI18n();
  const [consent, setConsent] = useState(false);
  const [language, setLanguage] = useState('zh-CN');
  const [state, setState] = useState<DictationState>({
    phase: 'IDLE',
    text: '',
    interim: '',
    error: '',
  });
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const controller = useRef<ReturnType<typeof createDictation> | null>(null);
  const supported = typeof window !== 'undefined' && recognitionFactory(window) !== null;
  const clear = useCallback((): void => {
    controller.current?.cancel();
    setConsent(false);
    setText('');
    setError('');
  }, []);
  useEffect(() => {
    const factory = recognitionFactory(window);
    if (!factory) return;
    const value = createDictation(factory, (next) => {
      setState(next);
      setText(next.text);
      if (next.phase === 'ERROR' && !next.text) setConsent(false);
    });
    controller.current = value;
    const hidden = (): void => {
      if (document.hidden) clear();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', clear);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', clear);
      value.dispose();
      controller.current = null;
    };
  }, [clear]);
  useEffect(() => {
    if (disabled) clear();
  }, [disabled, clear]);
  const recording = ['STARTING', 'LISTENING', 'STOPPING'].includes(state.phase);
  return (
    <details
      className="voice-panel"
      onToggle={(event) => {
        if (!event.currentTarget.open) clear();
      }}
    >
      <summary data-feature-target="voice">{t('语音输入 · 先核对文字')}</summary>
      <p className="fine-print">
        {t(
          '浏览器可能把音频发送给其语音服务。最多60秒，切换会话、权限或离开页面会取消录入。识别结果不会自动发送，也不能确认订单；请核对代码、数量和价格。',
        )}
      </p>
      {!supported && <p role="status">{t('当前浏览器不支持语音识别，请使用键盘输入。')}</p>}
      <label className="check">
        <input
          type="checkbox"
          checked={consent}
          disabled={disabled || !supported}
          onChange={(event) => {
            if (!event.target.checked) {
              clear();
              return;
            }
            // A fresh opt-in must not keep an empty result from the previous attempt.
            if (state.phase === 'ERROR' && !text) controller.current?.cancel();
            setConsent(true);
          }}
        />
        {t('本次允许使用浏览器麦克风与语音服务')}
      </label>
      <label>
        {t('识别语言')}
        <select
          value={language}
          disabled={recording}
          onChange={(event) => setLanguage(event.target.value)}
        >
          <option value="zh-CN">{t('简体中文')}</option>
          <option value="zh-TW">{t('繁體中文')}</option>
          <option value="en-US">English</option>
        </select>
      </label>
      <div className="actions">
        <button
          type="button"
          disabled={disabled || !consent || !supported || recording || Boolean(state.text)}
          onClick={() => {
            setError('');
            controller.current?.start(language);
          }}
        >
          {t('开始语音输入')}
        </button>
        <button
          type="button"
          disabled={!recording || state.phase === 'STOPPING'}
          onClick={() => controller.current?.stop()}
        >
          {t('停止并核对')}
        </button>
        <button type="button" onClick={clear}>
          {t('清除识别文字')}
        </button>
      </div>
      <p role="status">
        {state.phase === 'STARTING'
          ? t('等待浏览器麦克风许可…')
          : state.phase === 'LISTENING'
            ? t('正在听取语音…')
            : state.phase === 'STOPPING'
              ? t('等待最终识别文字…')
              : text.trim()
                ? t('请核对后加入草稿')
                : consent && state.phase === 'IDLE'
                  ? t('准备就绪。点击「开始语音输入」，看到「正在听取语音」后再说话。')
                  : null}
        {state.interim ? ' ' + t('临时识别：{text}', { text: state.interim }) : ''}
      </p>
      <label>
        {t('待核对的识别文字')}
        <textarea
          value={text}
          disabled={disabled || !consent || recording}
          maxLength={20000}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {(state.error || error) && <p role="alert">{voiceErrorCopy(error || state.error, t)}</p>}
      <button
        type="button"
        disabled={disabled || !consent || recording || !text.trim()}
        onClick={() => {
          try {
            onAccept(text);
            clear();
          } catch (failure) {
            setError(failure instanceof Error ? failure.message : '无法加入草稿。');
          }
        }}
      >
        {t('核对后加入草稿')}
      </button>
    </details>
  );
}
