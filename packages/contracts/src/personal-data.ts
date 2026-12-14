import { z } from 'zod';
import { JsonObjectSchema } from './api.ts';
export const PersonalDataCategorySchema = z.enum(['PROFILE', 'DISPLAY', 'RESEARCH_MEMORY']);
export type PersonalDataCategory = z.infer<typeof PersonalDataCategorySchema>;
const categories = z
  .array(PersonalDataCategorySchema)
  .min(1)
  .max(3)
  .refine((rows) => new Set(rows).size === rows.length);
export const PersonalDataAccessSchema = z.strictObject({
  allowedScopes: z.array(z.literal('portfolio')).max(1),
});
export const PersonalDataPrepareSchema = PersonalDataAccessSchema.extend({
  categories,
  action: z.enum(['EXPORT', 'CLEAR']),
});
export const PersonalDataPreviewSchema = z.strictObject({
  id: z.uuid(),
  action: z.enum(['EXPORT', 'CLEAR']),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  items: z
    .array(
      z.strictObject({
        category: PersonalDataCategorySchema,
        revision: z.number().int().nonnegative().safe(),
        count: z.number().int().nonnegative().safe(),
        fields: z.array(z.string()),
        fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .min(1)
    .max(3),
  retained: z.array(z.string()),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
export type PersonalDataPreview = z.infer<typeof PersonalDataPreviewSchema>;
export const PersonalDataConfirmSchema = PersonalDataAccessSchema.extend({
  id: z.uuid(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  humanReviewed: z.literal(true),
});
export const PersonalDataExportSchema = z.strictObject({
  schemaVersion: z.literal(1),
  exportedAt: z.iso.datetime(),
  scope: z.literal('SELECTED_PERSONAL_FIELDS'),
  records: z
    .array(
      z.strictObject({
        category: PersonalDataCategorySchema,
        revision: z.number().int().nonnegative().safe(),
        data: JsonObjectSchema,
      }),
    )
    .min(1)
    .max(3),
  excluded: z.array(z.string()),
});
export const PersonalDataClearSchema = z.strictObject({
  cleared: z.array(PersonalDataCategorySchema),
  retained: z.array(z.string()),
  erasedFromBackups: z.literal(false),
});
