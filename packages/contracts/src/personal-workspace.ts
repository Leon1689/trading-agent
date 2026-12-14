import { z } from 'zod';
import { LanguageSchema } from './language.ts';

const id = z.string().min(1).max(160);
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const conversationIdSchema = id;
export const conversationQuerySchema = z
  .object({
    query: z.string().max(300).optional(),
    includeArchived: z.boolean().optional(),
    limit: z.number().int().min(1).max(1000).optional(),
    offset: z.number().int().nonnegative().optional(),
  })
  .strict();
export const conversationCreateSchema = z
  .object({ title: z.string().trim().min(1).max(200).optional() })
  .strict();
export const conversationUpdateSchema = z
  .object({
    id,
    revision: revision.optional(),
    title: z.string().trim().min(1).max(200).optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .strict();
export const recordRevisionSchema = z.object({ id, revision }).strict();
export const inboxQuerySchema = z
  .object({
    limit: z.number().int().min(1).max(1000).optional(),
    offset: z.number().int().nonnegative().optional(),
  })
  .strict();
export const preferencesInputSchema = z
  .object({
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    language: LanguageSchema,
    timezone: z
      .string()
      .min(1)
      .max(100)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }),
  })
  .strict();
