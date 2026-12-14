interface ActiveReading {
  stop(): void;
}
let active: ActiveReading | null = null;
/** One explicit playback at a time; no document-wide text collection or automatic playback. */
export function startReading(
  engine: SpeechSynthesis,
  utterance: SpeechSynthesisUtterance,
  publish: (state: 'READING' | 'FINISHED' | 'STOPPED' | 'ERROR') => void,
): () => void {
  active?.stop();
  if (engine.speaking || engine.pending) throw new Error('浏览器已有朗读任务，请先停止后重试。');
  if (!utterance.text.trim() || utterance.text.length > 20000)
    throw new Error('朗读文字为空或超过20000字符，请分段处理。');
  let ended = false;
  const finish = (state: 'FINISHED' | 'STOPPED' | 'ERROR'): void => {
    if (ended) return;
    ended = true;
    utterance.onend = null;
    utterance.onerror = null;
    if (active === reading) active = null;
    publish(state);
  };
  const reading: ActiveReading = {
    stop() {
      if (ended) return;
      finish('STOPPED');
      engine.cancel();
    },
  };
  active = reading;
  utterance.onend = () => finish('FINISHED');
  utterance.onerror = () => finish('ERROR');
  publish('READING');
  try {
    engine.speak(utterance);
  } catch {
    finish('ERROR');
    engine.cancel();
  }
  return () => reading.stop();
}
