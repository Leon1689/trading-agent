import { z } from 'zod';
export const fileImportSchema = z
  .object({
    name: z.string(),
    content: z.string().optional(),
    mimeType: z.string().optional(),
    dataBase64: z.string().optional(),
  })
  .strict();
export const reportSaveSchema = z.object({ name: z.string(), content: z.string() }).strict();
export const fileIdSchema = z.string().min(1).max(160);
