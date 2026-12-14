import { z } from 'zod';
export const accountIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,40}$/);
export const UniqueSessionAccountsSchema = z
  .array(accountIdSchema)
  .min(1)
  .max(10000)
  .refine((ids) => new Set(ids).size === ids.length);
