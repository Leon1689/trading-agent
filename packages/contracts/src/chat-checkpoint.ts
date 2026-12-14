import { z } from 'zod';
import { BusinessEventSchema } from './events.ts';

export const ChatCheckpointSchema = z
  .strictObject({
    throughSequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    baseSequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    eventCount: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    createdAt: z.iso.datetime(),
    partial: z.boolean(),
    events: z.array(BusinessEventSchema).max(120),
  })
  .superRefine((value, context) => {
    let previous = value.baseSequence;
    for (const event of value.events) {
      if (
        !event.type.startsWith('chat.') ||
        event.type === 'chat.turn.checkpoint' ||
        event.sequence <= previous ||
        event.sequence > value.throughSequence
      ) {
        context.addIssue({ code: 'custom', message: 'Invalid checkpoint event order or type' });
      }
      previous = event.sequence;
    }
    if (value.baseSequence >= value.throughSequence || !value.events.length)
      context.addIssue({ code: 'custom', message: 'Invalid checkpoint boundary' });
  });
export const ChatCheckpointPayloadSchema = z.strictObject({
  reason: z.literal('EVENT_HISTORY_TRIMMED'),
  checkpoint: ChatCheckpointSchema,
});
