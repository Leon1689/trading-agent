import { z } from 'zod';
import { DiagnosticIdSchema, TaskDiagnosticsSchema } from './task-diagnostics.ts';

export const RequestCorrelationSchema = z.strictObject({
  traceId: DiagnosticIdSchema.optional(),
  taskId: DiagnosticIdSchema.optional(),
});

export const RunDiagnosticsSchema = TaskDiagnosticsSchema.extend({
  taskId: DiagnosticIdSchema,
  startedAt: z.iso.datetime(),
  trigger: z.enum(['MANUAL', 'SCHEDULED']),
  accounts: TaskDiagnosticsSchema.shape.accounts.unwrap(),
});
