import { z } from 'zod';
export const LegacyLedgerProposalSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    requestId: z.string().min(1),
    action: z.enum(['savePosition', 'saveTrade', 'assign']),
    data: z.record(z.string(), z.unknown()),
  })
  .strict();
export const LegacyLedgerProposalResultSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    proposals: z.array(z.object({ status: z.string() }).passthrough()),
  })
  .passthrough();
export const LegacyFeedbackSchema = z
  .object({
    id: z.string().min(1),
    messageIndex: z.number().int().nonnegative(),
    rating: z.enum(['good', 'bad']),
    note: z.string().optional(),
  })
  .strict();
