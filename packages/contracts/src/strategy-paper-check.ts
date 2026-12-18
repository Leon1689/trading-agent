import { z } from 'zod';
import { IbkrPaperAccountIdSchema } from './account-id.ts';

const id = z.string().min(1).max(160);
const revision = z.number().int().positive().safe();
const count = z.number().int().min(0).max(100000);
export const PaperCheckRequestSchema = z.strictObject({
  accountId: IbkrPaperAccountIdSchema,
  selectionRevision: revision,
});
export const PaperCheckResultSchema = PaperCheckRequestSchema.extend({
  basis: z.literal('RECENT_PAPER_EXECUTIONS'),
  snapshotId: id,
  snapshotRevision: revision,
  receivedAt: z.iso.datetime({ offset: true }),
  total: count,
  matched: count,
  missing: count,
  different: count,
  ambiguous: count,
  incomplete: count,
  exceptions: z
    .array(
      z.strictObject({
        executionId: id,
        reason: z.enum([
          'MISSING',
          'AMBIGUOUS',
          'INCOMPLETE',
          'DATE',
          'INSTRUMENT',
          'SIDE',
          'QUANTITY',
          'CURRENCY',
          'PRICE',
          'COMMISSION',
        ]),
      }),
    )
    .max(20),
}).refine(
  (x) =>
    x.matched + x.missing + x.different + x.ambiguous + x.incomplete === x.total &&
    x.exceptions.length === Math.min(20, x.total - x.matched) &&
    new Set(x.exceptions.map((row) => row.executionId)).size === x.exceptions.length,
);
export type PaperCheckRequest = z.infer<typeof PaperCheckRequestSchema>;
export type PaperCheckResult = z.infer<typeof PaperCheckResultSchema>;
