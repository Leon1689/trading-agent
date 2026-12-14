import { parseWireJson } from '../../../../packages/contracts/src/wire-json.ts';
import { BusinessEventSchema } from '../../../../packages/contracts/src/events.ts';
import type { ChatStreamEvent } from '../../../../packages/contracts/src/chat-stream.ts';

/** Parses only the server's durable envelopes. It never invokes a task or retries POST. */
export async function readEventStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: ChatStreamEvent) => void,
  signal?: AbortSignal,
  onFrame?: () => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  const abort = (): void => {
    void reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener('abort', abort, { once: true });
  const consume = (): void => {
    let end: number;
    while ((end = pending.indexOf('\n\n')) >= 0) {
      signal?.throwIfAborted();
      if (end > 4_000_000) throw new Error('单个事件超出界面处理限额。');
      const frame = pending.slice(0, end);
      pending = pending.slice(end + 2);
      const fields: Record<string, string[]> = Object.create(null);
      for (const line of frame.split('\n')) {
        if (!line || line.startsWith(':')) continue;
        const split = line.indexOf(':');
        const key = split < 0 ? line : line.slice(0, split);
        const value = split < 0 ? '' : line.slice(split + 1).replace(/^ /, '');
        if (!['data', 'event', 'id'].includes(key)) throw new Error('事件包含未知字段。');
        (fields[key] ??= []).push(value);
      }
      if (!fields.data) {
        if (fields.id || fields.event) throw new Error('事件缺少内容。');
        if (frame.split('\n').some((line) => line.startsWith(':'))) onFrame?.();
        continue;
      }
      if (fields.event?.[0] === 'stream.error')
        throw new Error('事件读取已中断，请重新连接继续读取。');
      const parsed = BusinessEventSchema.parse(parseWireJson(fields.data.join('\n')));
      if (
        fields.id?.length !== 1 ||
        fields.event?.length !== 1 ||
        fields.id[0] !== String(parsed.sequence) ||
        fields.event?.[0] !== parsed.type
      )
        throw new Error('事件游标或类型与数据不一致。');
      onEvent(parsed);
      onFrame?.();
    }
  };
  try {
    signal?.throwIfAborted();
    while (true) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      pending += decoder.decode(value, { stream: !done });
      pending = pending.replace(/\r\n/g, '\n');
      consume();
      if (pending.length > 4_000_000) throw new Error('单个事件超出界面处理限额。');
      if (done) {
        if (pending.split('\n').some((line) => line.trim() && !line.startsWith(':')))
          throw new Error('事件流未完整结束，请继续读取。');
        return;
      }
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
