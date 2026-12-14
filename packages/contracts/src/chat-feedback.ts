import { z } from 'zod';

export const ChatFeedbackInputSchema = z.strictObject({
  chatId: z.string().min(1).max(160),
  chatRevision: z.number().int().positive(),
  messageIndex: z.number().int().nonnegative(),
  rating: z.enum(['good', 'bad']),
  note: z.string().max(2000).default(''),
});
export type ChatFeedbackInput = z.infer<typeof ChatFeedbackInputSchema>;
export const ChatFeedbackRecordSchema = ChatFeedbackInputSchema.extend({
  id: z.string(),
  revision: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime().optional(),
});
export type ChatFeedbackRecord = z.infer<typeof ChatFeedbackRecordSchema>;
