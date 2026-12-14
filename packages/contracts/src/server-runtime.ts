import { z } from 'zod';
import { DeploymentConfigurationSchema } from './deployment-config.ts';

/** Maximum wall time to receive a request, independent of the operation it requests. */
export const HTTP_REQUEST_TIMEOUT_MS = 30_000;

export const ServerListenSchema = z.strictObject({
  port: z.number().int().min(0).max(65535).default(3100),
  sessionTtlMs: z
    .number()
    .int()
    .min(1)
    .max(24 * 3_600_000)
    .optional(),
});
/** Select only server budgets; model and broker configuration never enter maintenance. */
export const ServerSettingsSchema = z.strictObject({
  limits: DeploymentConfigurationSchema.shape.limits,
  strategyMonitoring: DeploymentConfigurationSchema.shape.strategyMonitoring,
  scheduler: DeploymentConfigurationSchema.shape.scheduler,
  orderMonitoring: DeploymentConfigurationSchema.shape.orderMonitoring,
});
export type ServerSettings = z.infer<typeof ServerSettingsSchema>;
