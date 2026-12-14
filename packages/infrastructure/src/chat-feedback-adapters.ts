import type { ChatFeedbackRecord } from '../../domain/src/chat-feedback.ts';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  ChatFeedbackInputSchema,
  ChatFeedbackRecordSchema,
} from '../../contracts/src/chat-feedback.ts';
import { ChatFeedbackService } from '../../application/src/chat-feedback.ts';
import type { FeedbackHumanContext } from '../../domain/src/chat-feedback.ts';

interface FeedbackStore {
  require(kind: string, id: string): unknown;
  put(kind: string, id: string, body: object, expectedRevision: number): unknown;
  append(event: object): void;
  transaction<T>(work: () => T): T;
}
const chatSchema = z.object({
  revision: z.number().int().positive(),
  status: z.string(),
  deleted: z.boolean().default(false),
  messages: z.array(z.object({ role: z.string() })),
});
export function createChatFeedbackAdapter(input: {
  store: FeedbackStore;
  now(): number;
  fail(code: string, message: string, status?: number): Error;
}): Readonly<{ record: (value: unknown, context: FeedbackHumanContext) => ChatFeedbackRecord }> {
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const result = schema.safeParse(value);
    if (!result.success) throw input.fail('VALIDATION_FAILED', '回答反馈参数或持久记录无效。');
    return result.data;
  };
  const service = new ChatFeedbackService({
    chats: { read: (id) => parse(chatSchema, input.store.require('chat', id)) },
    records: {
      create: (data) =>
        input.store.transaction(() => {
          const id = randomUUID();
          const saved = parse(ChatFeedbackRecordSchema, input.store.put('feedback', id, data, 0));
          input.store.append({
            operation: 'chat.feedback',
            actor: 'human',
            status: 'OK',
            chatId: data.chatId,
            messageIndex: data.messageIndex,
            rating: data.rating,
            feedbackId: id,
          });
          return saved;
        }),
    },
    now: input.now,
    fail: input.fail,
  });
  return Object.freeze({
    record: (value: unknown, context: FeedbackHumanContext) =>
      service.record(parse(ChatFeedbackInputSchema, value), context),
  });
}
