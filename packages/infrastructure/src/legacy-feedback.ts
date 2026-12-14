import { LegacyFeedbackSchema } from '../../contracts/src/legacy-ledger.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { createChatFeedbackAdapter } from './chat-feedback-adapters.ts';
import type { TradingStore } from './trading-store.ts';

/** Old clients have no revision field. Resolve it synchronously and use the current feedback use case. */
export function createLegacyFeedback(
  store: Pick<TradingStore, 'require' | 'put' | 'append' | 'transaction'>,
  now: () => number,
) {
  const service = createChatFeedbackAdapter({
    store,
    now,
    fail: (code, message, status) => new TradingError(code, message, status),
  });
  return (value: unknown): unknown => {
    const parsed = LegacyFeedbackSchema.safeParse(value);
    if (!parsed.success) throw new TradingError('INVALID_INPUT', '回答反馈参数无效。');
    const input = parsed.data;
    const chat = store.require('chat', input.id);
    const result = service.record(
      {
        chatId: input.id,
        chatRevision: chat.revision,
        messageIndex: input.messageIndex,
        rating: input.rating,
        note: input.note ?? '',
      },
      { actor: 'human', authority: 'HUMAN_UI' },
    );
    return {
      ...input,
      id: result.id,
      revision: result.revision,
      createdAt: result.createdAt,
      updatedAt: result.updatedAt,
    };
  };
}
