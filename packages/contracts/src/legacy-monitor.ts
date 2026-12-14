import { z } from 'zod';

/** Legacy transport shape only. OrderMonitor owns revision, interval and state rules. */
export const LegacyMonitorWatchSchema = z.object({
  id: z.string().min(1),
  revision: z.number().finite(),
  enabled: z.boolean(),
  intervalMs: z.number().finite().optional(),
});
export const LegacyMonitorStatusSchema = z.object({ id: z.string().optional() });
