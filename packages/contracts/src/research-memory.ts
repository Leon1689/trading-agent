import { z } from 'zod';
import { ApiScopeSchema } from './api.ts';
const category = z.enum(['OUTPUT', 'RESEARCH', 'WHEEL', 'RISK']);
const version = z.number().int().positive().safe();
const revision = z.number().int().nonnegative().safe();
const fields = {
  category,
  text: z.string().trim().min(1).max(1000),
  sourceNote: z.string().trim().min(1).max(250),
};
export const ResearchMemoryEntrySchema = z.strictObject({
  id: z.uuid(),
  version,
  category,
  text: fields.text,
  source: z.strictObject({
    kind: z.literal('USER_ENTRY'),
    note: fields.sourceNote,
    capturedAt: z.iso.datetime(),
  }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
const entries = z
  .array(ResearchMemoryEntrySchema)
  .max(40)
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length);
export const ResearchMemoryBookSchema = z.strictObject({
  id: z.literal('personal'),
  revision,
  entries,
  updatedAt: z.iso.datetime().optional(),
});
export const ResearchMemoryContextSchema = z.strictObject({ revision, entries });
export const ResearchMemoryAccessSchema = z.strictObject({
  allowedScopes: z.array(ApiScopeSchema).max(ApiScopeSchema.options.length),
});
export const ResearchMemorySaveSchema = ResearchMemoryAccessSchema.extend({ ...fields, revision });
export const ResearchMemoryRemoveSchema = ResearchMemoryAccessSchema.extend({
  revision,
  confirmed: z.literal(true),
});
export type ResearchMemoryBook = z.infer<typeof ResearchMemoryBookSchema>;
export type ResearchMemorySave = z.infer<typeof ResearchMemorySaveSchema>;
