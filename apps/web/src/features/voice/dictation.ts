export type DictationPhase = 'IDLE' | 'STARTING' | 'LISTENING' | 'STOPPING' | 'FINAL' | 'ERROR';
export interface DictationState {
  phase: DictationPhase;
  text: string;
  interim: string;
  error: string;
}
export interface RecognitionSession {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult:
    | ((event: { results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }> }) => void)
    | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export function recognitionFactory(host: object): (() => RecognitionSession) | null {
  const value: unknown =
    Reflect.get(host, 'SpeechRecognition') ?? Reflect.get(host, 'webkitSpeechRecognition');
  if (typeof value !== 'function') return null;
  // Browser extension API is absent from lib.dom; this assertion is confined to its constructor boundary.
  const Constructor = value as new () => RecognitionSession;
  return () => new Constructor();
}
const empty = (): DictationState => ({ phase: 'IDLE', text: '', interim: '', error: '' });
const errors: Readonly<Record<string, string>> = {
  'not-allowed': '未取得麦克风或语音服务许可。请使用键盘，或自行在浏览器设置中检查权限。',
  'service-not-allowed': '浏览器拒绝使用语音服务。',
  'audio-capture': '没有可用的麦克风。',
  'no-speech': '未识别到语音，请重新开始或使用键盘。',
  network: '语音服务连接失败；浏览器识别可能需要网络。',
  'language-not-supported': '当前语音服务不支持所选语言。',
};
/** Single-utterance recognition only returns text. This module has no API client or submission capability. */
export function createDictation(
  factory: () => RecognitionSession,
  publish: (state: DictationState) => void,
): { start(language: string): void; stop: () => void; cancel(): void; dispose(): void } {
  let session: RecognitionSession | null = null;
  let state = empty();
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  let finalTimer: ReturnType<typeof setTimeout> | undefined;
  const emit = (next: DictationState): void => {
    state = next;
    if (!disposed) publish({ ...state });
  };
  function release(abort: boolean): void {
    clearTimeout(timer);
    clearTimeout(stopTimer);
    clearTimeout(finalTimer);
    const old = session;
    session = null;
    if (!old) return;
    old.onresult = null;
    old.onerror = null;
    old.onstart = null;
    old.onend = null;
    if (abort) {
      try {
        old.abort();
      } catch {
        /* Already stopped by the browser. */
      }
    }
  }
  function fail(message: string, abort = true): void {
    release(abort);
    emit({ ...state, phase: 'ERROR', interim: '', error: message });
  }
  function stop(): void {
    if (!session || !['STARTING', 'LISTENING'].includes(state.phase)) return;
    // A completed utterance can arrive either side of stop(). Keep its fallback alive.
    const current = session;
    const message = '语音服务未能停止；本次录音已取消。';
    emit({ ...state, phase: 'STOPPING' });
    // Some mobile implementations never deliver end when a permission prompt
    // or the final network response is interrupted. Keep the original 60s cap.
    stopTimer = setTimeout(() => {
      if (session !== current) return;
      if (state.text && !state.interim) {
        release(true);
        emit({ ...state, phase: 'FINAL' });
      } else fail(message);
    }, 5000);
    try {
      current.stop();
    } catch {
      if (session === current) fail(message);
    }
  }
  return {
    start(language: string): void {
      if (disposed || session) return;
      if (!['zh-CN', 'zh-TW', 'en-US'].includes(language)) {
        fail('请选择支持的识别语言。');
        return;
      }
      emit({ ...empty(), phase: 'STARTING' });
      try {
        const current = factory();
        session = current;
        current.lang = language;
        current.continuous = false;
        current.interimResults = true;
        current.maxAlternatives = 1;
        const valid = (): boolean => session === current && !disposed;
        current.onstart = () => {
          if (valid() && state.phase === 'STARTING') emit({ ...state, phase: 'LISTENING' });
        };
        current.onresult = (event) => {
          if (!valid()) return;
          const results = event.results;
          if (
            !results ||
            !Number.isInteger(results.length) ||
            results.length < 0 ||
            results.length > 512
          ) {
            fail('语音结果无效。');
            return;
          }
          const final: string[] = [];
          const interim: string[] = [];
          let length = Math.max(0, results.length - 1);
          for (let index = 0; index < results.length; index++) {
            const result = results[index];
            const text = result?.[0]?.transcript;
            if (
              !result ||
              typeof result.isFinal !== 'boolean' ||
              typeof text !== 'string' ||
              (length += text.length) > 20000
            ) {
              fail('语音结果无效或超过20000字符，请分段录入。');
              return;
            }
            (result.isFinal ? final : interim).push(text);
          }
          emit({ ...state, text: final.join(' ').trim(), interim: interim.join(' ').trim() });
          // A few engines deliver final text without firing end. Only a completed
          // utterance can finish here. Interim and cancelled speech never enter the field.
          clearTimeout(finalTimer);
          if (state.text && !state.interim) {
            finalTimer = setTimeout(() => {
              if (!valid()) return;
              release(true);
              emit({ ...state, phase: 'FINAL', interim: '' });
            }, 1200);
          }
        };
        current.onerror = (event) => {
          if (!valid()) return;
          const code = event.error ?? '';
          fail(
            (Object.hasOwn(errors, code) && errors[code]) ||
              '语音识别未完成，请检查浏览器能力后重试。',
          );
        };
        current.onend = () => {
          if (!valid()) return;
          if (!state.text) {
            fail('未识别到语音，请重新开始或使用键盘。', false);
            return;
          }
          release(false);
          emit({ ...state, phase: 'FINAL', interim: '' });
        };
        timer = setTimeout(() => {
          if (!valid()) return;
          if (!state.text) {
            fail('未识别到语音，请重新开始或使用键盘。');
            return;
          }
          release(true);
          emit({
            ...state,
            phase: 'FINAL',
            interim: '',
            error: '已达到60秒录入上限。',
          });
        }, 60000);
        current.start();
      } catch {
        fail('无法启动语音识别，请检查浏览器支持和权限。');
      }
    },
    stop,
    cancel(): void {
      release(true);
      emit(empty());
    },
    dispose(): void {
      disposed = true;
      release(true);
    },
  };
}
export function appendDictation(draft: string, transcript: string): string {
  const text = transcript.trim();
  if (!text) throw new Error('未识别到语音，请重新开始或使用键盘。');
  const combined = draft ? `${draft}\n${text}` : text;
  if (combined.length > 20000) throw new Error('超过20000字符，请缩短问题。');
  return combined;
}
