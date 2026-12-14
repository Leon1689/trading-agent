import { z } from 'zod';
export const SharePreviewInputSchema = z.strictObject({
  sourceType: z.enum(['chat', 'file']),
  sourceId: z.string().min(1).max(160),
  expiresInHours: z.number().int().min(1).max(168),
});
export const ShareCreateInputSchema = SharePreviewInputSchema.extend({
  sourceRevision: z.number().int().positive(),
  previewHash: z.string().regex(/^[a-f0-9]{64}$/),
  accepted: z.literal(true),
});
export type SharePreviewInput = z.infer<typeof SharePreviewInputSchema>;
export type ShareCreateInput = z.infer<typeof ShareCreateInputSchema>;
