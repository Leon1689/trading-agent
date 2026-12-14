import { z } from 'zod';
import { RunDiagnosticsSchema } from './run-diagnostics.ts';

/** Session selection is context only; it is not the target account or broker authentication. */
export const HttpRequestDiagnosticsSchema = z.strictObject({
  diagnostics: RunDiagnosticsSchema,
  method: z.enum(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'OTHER']),
  route: z
    .string()
    .max(500)
    .regex(/^(?:UNMATCHED|\/api\/[A-Za-z0-9_/:.*{}-]+)$/),
  accountScope: z.enum(['SESSION_SELECTION', 'NONE']),
});
export type HttpRequestDiagnostics = z.infer<typeof HttpRequestDiagnosticsSchema>;

export const HttpResponseDiagnosticsSchema = z.strictObject({
  status: z.number().int().min(100).max(599),
});
export type HttpResponseDiagnostics = z.infer<typeof HttpResponseDiagnosticsSchema>;
