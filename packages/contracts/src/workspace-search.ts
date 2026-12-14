import { z } from 'zod';
import { ApiScopesSchema } from './api.ts';

export const WorkspaceSearchInputSchema = z.strictObject({
  query: z.string().trim().min(1).max(300),
  kinds: z
    .array(z.enum(['CHAT', 'STRATEGY', 'NOTIFICATION']))
    .min(1)
    .max(3),
  allowedScopes: ApiScopesSchema,
  includeArchived: z.boolean().default(false),
  includeDeleted: z.boolean().default(false),
  limit: z.number().int().min(1).max(100).default(30),
  offset: z.number().int().nonnegative().max(1000000).default(0),
});
export type SearchInput = z.infer<typeof WorkspaceSearchInputSchema>;
