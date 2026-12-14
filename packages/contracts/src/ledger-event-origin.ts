import { z } from 'zod';
import { DiagnosticIdSchema, TaskDiagnosticsSchema } from './task-diagnostics.ts';
import { RequestCorrelationSchema } from './run-diagnostics.ts';

/** Host context only: never an authorization or an asserted ledger account binding. */
export const LedgerEventOriginSchema = z
  .strictObject({
    correlation: RequestCorrelationSchema.refine((value) => !!(value.traceId || value.taskId)),
    request: z.strictObject({ traceId: DiagnosticIdSchema, taskId: DiagnosticIdSchema }).optional(),
    accounts: TaskDiagnosticsSchema.shape.accounts.unwrap(),
    accountScope: z.enum(['SESSION_SELECTION', 'NONE']),
  })
  .refine((value) => value.accountScope !== 'NONE' || value.accounts.length === 0);
export type LedgerEventOrigin = z.infer<typeof LedgerEventOriginSchema>;
