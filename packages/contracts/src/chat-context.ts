import { z } from 'zod';
import { AccountSelectionSchema } from './account-selection.ts';
import { AccessScopesSchema } from './access-scopes.ts';

export const ChatConstraintActionSchema = z.enum(['PIN', 'RELEASE']);
export const ChatContextFields = {
  selection: AccountSelectionSchema.optional(),
  constraint: ChatConstraintActionSchema.optional(),
  expectedChatRevision: z.number().int().positive().safe().optional(),
};
export const ConfirmedTextSchema = z
  .string()
  .min(1)
  .max(1400)
  .refine((text) => text.trim().length > 0 && !text.includes('\u0000'));
export const ConstraintHistorySchema = z.array(
  z
    .object({
      role: z.string(),
      content: z.string(),
      selection: AccountSelectionSchema.optional(),
      constraint: ChatConstraintActionSchema.optional(),
    })
    .superRefine((msg, c) => {
      if (msg.role !== 'user' && (msg.constraint !== undefined || msg.selection !== undefined))
        c.addIssue({ code: 'custom', message: 'Only user turns can define the context' });
      if (msg.constraint === 'PIN' && !ConfirmedTextSchema.safeParse(msg.content).success)
        c.addIssue({ code: 'custom', message: 'Invalid pinned turn' });
    }),
);
export const ResearchConstraintSchema = z.strictObject({
  text: ConfirmedTextSchema.nullable(),
  userTurn: z.number().int().positive().safe(),
  selection: AccountSelectionSchema,
  scopes: AccessScopesSchema,
});
