import { z } from 'zod';
import { ApiScopesSchema } from './api.ts';
import {
  StrategyArchiveInputSchema,
  StrategyMonitorMutationSchema,
  StrategyMonitorSnapshotSchema,
  StrategyMonitorStartSchema,
  StrategySnapshotInputSchema,
  StrategyMonitorSchema,
} from './strategy-controls.ts';

export const StrategyMonitoringSettingsSchema = z.strictObject({
  enabled: z.boolean().default(true),
  pollMs: z.number().int().min(1000).max(60000).default(5000),
  maxActiveMonitors: z.number().int().min(1).max(100).default(10),
  leaseMs: z.number().int().min(1000).max(300000).default(60000),
  maxPaperSignalAgeMs: z.number().int().min(1000).max(86400000).default(86400000),
});
export const MonitorScopesSchema = z.strictObject({ allowedScopes: ApiScopesSchema });
export const MonitorStartRequestSchema = MonitorScopesSchema.extend({
  input: StrategyMonitorStartSchema,
});
export const MonitorSnapshotRequestSchema = MonitorScopesSchema.extend({
  input: StrategySnapshotInputSchema,
});
export const MonitorMutationRequestSchema = MonitorScopesSchema.extend({
  input: StrategyMonitorMutationSchema,
});
export const MonitorReplaceRequestSchema = MonitorScopesSchema.extend({
  input: StrategyMonitorSnapshotSchema,
});
export const StrategyArchiveRequestSchema = MonitorScopesSchema.extend({
  input: StrategyArchiveInputSchema,
});
export const MonitorStatusSchema = z.strictObject({
  monitors: z.array(StrategyMonitorSchema),
  limits: StrategyMonitoringSettingsSchema,
});
