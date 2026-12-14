import { z } from 'zod';

/** Migration envelope, not a replacement for the official SDK message union. */
export const LegacyTranscriptMessageSchema = z.looseObject({
  role: z.enum(['system', 'user', 'assistant', 'toolResult']),
  timestamp: z.number().finite(),
  content: z.union([z.string(), z.array(z.unknown())]),
});
export const LegacyTranscriptSchema = z.array(LegacyTranscriptMessageSchema);
export type LegacyTranscriptMessage = z.infer<typeof LegacyTranscriptMessageSchema>;
