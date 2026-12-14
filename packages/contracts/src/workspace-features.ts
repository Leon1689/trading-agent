import { z } from 'zod';
const id = z.string().min(1).max(160);
const revision = z.number().int().positive();
export const workspaceRecordIdSchema = id;
export const workspaceRevisionSchema = z.object({ id, revision }).strict();
export const workspaceSearchSchema = z
  .object({
    query: z.string().max(300).optional(),
    includeArchived: z.boolean().optional(),
    includeDeleted: z.boolean().optional(),
    limit: z.number().int().min(1).max(1000).optional(),
    offset: z.number().int().nonnegative().optional(),
  })
  .strict();
export const workspaceForkSchema = z
  .object({
    id,
    revision,
    messageIndex: z.number().int().nonnegative(),
    replacement: z
      .string()
      .min(1)
      .max(20_000)
      .refine((value) => !!value.trim()),
    title: z.string().min(1).max(300).optional(),
  })
  .strict();
export const shareCreateSchema = z
  .object({
    sourceType: z.enum(['chat', 'file']),
    sourceId: id,
    expiresInHours: z.number().int().min(1).max(168),
  })
  .strict();
export const shareTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const briefCreateSchema = z
  .object({
    name: z.string().min(1).max(300),
    symbols: z
      .array(z.string().regex(/^[A-Z0-9.-]{1,24}$/))
      .min(1)
      .max(8),
    intervalMs: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    enabled: z.boolean(),
  })
  .strict();
export const briefUpdateSchema = workspaceRevisionSchema.extend({ enabled: z.boolean() });
export const profileUpdateSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    displayName: z
      .string()
      .min(1)
      .max(80)
      .refine((value) => !!value.trim()),
    bio: z.string().max(500).optional(),
  })
  .strict();
