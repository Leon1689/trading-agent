import { z } from 'zod';

export const DiagnosticIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
export const TaskDiagnosticsSchema = z.strictObject({
  traceId: DiagnosticIdSchema,
  accounts: z
    .array(
      z.strictObject({
        accountId: z.string().min(1).max(160),
        environment: z.enum(['UNKNOWN', 'SYNTHETIC', 'LOCAL_SIM', 'PAPER', 'LIVE']),
        evidence: z.enum(['REQUEST_ONLY', 'SNAPSHOT_METADATA']),
      }),
    )
    .max(20)
    .nullable(),
});
export type TaskDiagnostics = z.infer<typeof TaskDiagnosticsSchema>;
