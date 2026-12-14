import { ChatContextFields } from './chat-context.ts';
import { AccessScopesSchema } from './access-scopes.ts';
import { ChatImageSchema } from './image-input.ts';
import { z } from 'zod';

export const chatTurnInputSchema = z
  .object({
    ...ChatContextFields,
    id: z.string().min(1).max(160),
    message: z
      .string()
      .min(1)
      .max(20_000)
      .refine((value) => value.trim().length > 0),
    allowedScopes: AccessScopesSchema.refine(
      (items) => new Set(items).size === items.length,
    ).optional(),
    memoryRevision: z.number().int().nonnegative().safe().optional(),
    attachments: z.array(ChatImageSchema).max(4).optional(),
  })
  .strict();
