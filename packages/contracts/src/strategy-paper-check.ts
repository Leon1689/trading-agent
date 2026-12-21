import { z } from 'zod';
import { IbkrPaperAccountIdSchema } from './account-id.ts';

const id = z.string().min(1).max(160);
const revision = z.number().int().positive().safe();
const count = z.number().int().min(0).max(100000);
const selection = z.strictObject({
  accountId: IbkrPaperAccountIdSchema,
  selectionRevision: revision,
});
const anchor = z.strictObject({ snapshotId: id, snapshotRevision: revision });
export const PaperCheckRequestSchema = selection.extend({
  history: anchor.optional(),
});
const instant = z.iso
  .datetime({ offset: true })
  .refine((value) => Number.isFinite(Date.parse(value)));
export const PaperCheckResultSchema = selection
  .extend({
    basis: z.enum(['RECENT_PAPER_EXECUTIONS', 'SAVED_PAPER_EXECUTIONS']),
    history: z
      .strictObject({
        snapshots: z.number().int().min(1).max(200),
        oldestReceivedAt: instant,
        onlyEarlier: count,
      })
      .optional(),
    snapshotId: id,
    snapshotRevision: revision,
    receivedAt: instant,
    total: count.positive(),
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
            'OTHER_STRATEGY_VERSION',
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
  })
  .refine((x) => {
    if ((x.basis === 'SAVED_PAPER_EXECUTIONS') !== !!x.history) return false;
    if (x.history) {
      const first = Date.parse(x.history.oldestReceivedAt);
      const last = Date.parse(x.receivedAt);
      if (
        first > last ||
        x.history.onlyEarlier > x.matched ||
        (x.history.snapshots === 1) !== (first === last) ||
        (x.history.snapshots === 1 && x.history.onlyEarlier > 0)
      )
        return false;
    }
    const remaining = {
      MISSING: x.missing,
      AMBIGUOUS: x.ambiguous,
      INCOMPLETE: x.incomplete,
      DIFFERENT: x.different,
    };
    for (const { reason } of x.exceptions) {
      const kind =
        reason === 'OTHER_STRATEGY_VERSION'
          ? 'AMBIGUOUS'
          : reason === 'MISSING' || reason === 'AMBIGUOUS' || reason === 'INCOMPLETE'
            ? reason
            : 'DIFFERENT';
      if (--remaining[kind] < 0) return false;
    }
    return (
      x.matched + x.missing + x.different + x.ambiguous + x.incomplete === x.total &&
      x.exceptions.length === Math.min(20, x.total - x.matched) &&
      new Set(x.exceptions.map((row) => row.executionId)).size === x.exceptions.length
    );
  });
export type PaperCheckRequest = z.infer<typeof PaperCheckRequestSchema>;
export type PaperCheckResult = z.infer<typeof PaperCheckResultSchema>;
