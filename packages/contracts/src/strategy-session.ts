import { z } from 'zod';
import { ApiScopesSchema } from './api.ts';
import { PaperAccountSchema } from './ibkr-paper.ts';
import { StrategyMonitorMutationSchema } from './strategy-controls.ts';

const binding = StrategyMonitorMutationSchema.extend({
  accountId: PaperAccountSchema,
  selectionRevision: z.number().int().positive().safe(),
});
export const MonitorSessionRequestSchema = binding.extend({
  allowedScopes: ApiScopesSchema,
  humanReviewed: z.literal(true),
});
export type MonitorSessionRequest = z.infer<typeof MonitorSessionRequestSchema>;

export const MonitorObservationSchema = z.discriminatedUnion('source', [
  z.strictObject({
    source: z.literal('IBKR_ISERVER_ACCOUNTS'),
    observedAt: z.iso.datetime(),
    status: z.enum(['PAPER_REPORTED', 'NOT_PAPER', 'NOT_LISTED', 'NOT_SELECTED']),
  }),
  z.strictObject({
    source: z.literal('LOCAL'),
    observedAt: z.null(),
    status: z.enum(['SYNTHETIC', 'READ_UNCONFIGURED', 'GATEWAY_MISMATCH']),
  }),
]);
export type MonitorObservation = z.infer<typeof MonitorObservationSchema>;
export const MonitorSessionReportSchema = binding.extend({
  observation: MonitorObservationSchema,
  readRevision: z.number().int().nonnegative().safe(),
  mode: z.literal('PAPER_DRAFT_ONLY'),
  submissionAuthorized: z.literal(false),
  requiresHumanConfirmation: z.literal(true),
});
export type MonitorSessionReport = z.infer<typeof MonitorSessionReportSchema>;
export function matchesMonitorSession(
  input: MonitorSessionRequest,
  row: MonitorSessionReport,
): boolean {
  return (
    input.id === row.id &&
    input.accountId === row.accountId &&
    input.expectedRevision === row.expectedRevision &&
    input.selectionRevision === row.selectionRevision
  );
}
