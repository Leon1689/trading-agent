import { z } from 'zod';

const sourceText = z.string().min(1).max(2000).nullable();
const sourceTime = z.string().min(1).max(120).nullable();
const referenceUrl = z
  .string()
  .max(4000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  });

/** A carried research reference, never a verified feed event or executable strategy rule. */
export const ResearchReferenceSchema = z.strictObject({
  kind: z.enum(['NEWS', 'PREDICTION', 'MARKET_VIEW']),
  taskId: z.string().min(1).max(200),
  taskGeneratedAt: z.iso.datetime({ offset: true }),
  title: z.string().min(1).max(10000),
  provider: sourceText,
  sourceId: sourceText,
  url: referenceUrl.nullable(),
  publishedAt: sourceTime,
  asOf: sourceTime,
  receivedAt: sourceTime,
  sourceConditions: z.string().min(1).max(8000).nullable(),
  verification: z.literal('REFERENCE_UNVERIFIED'),
});
export const ResearchOriginSchema = z.strictObject({
  reference: ResearchReferenceSchema,
  hypothesis: z.string().trim().min(1).max(2000),
  activationCondition: z.string().trim().min(1).max(4000),
});
export type ResearchReference = z.infer<typeof ResearchReferenceSchema>;
export type ResearchOrigin = z.infer<typeof ResearchOriginSchema>;
