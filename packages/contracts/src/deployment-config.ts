import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { z } from 'zod';
import { ConversionLimitsSchema } from './conversion-policy.ts';
import { PushConfigurationSchema } from './notification-push.ts';
import { independentModelKey } from './model-credential.ts';
import { ProviderSettingsSchema } from './provider-settings.ts';
import { StrategyMonitoringSettingsSchema } from './strategy-monitor-api.ts';
import { parseProviderJson } from './read-transport.ts';

const positive = z.number().int().positive().safe();
const path = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => !value.includes('\0'));
const loopback = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
      ['http:', 'https:'].includes(url.protocol) &&
      url.pathname.replace(/\/$/, '') === '/v1/api' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}, 'A local /v1/api execution gateway is required');
export const IbkrPaperConfigurationSchema = z
  .strictObject({
    // Historical no-op field: it never changes the loopback or PAPER policy.
    allowInsecureLocal: z.boolean().optional(),
    requireSingleAccount: z.literal(true).optional(),
    conversionLimits: ConversionLimitsSchema.optional(),
    amendmentAccountIds: z
      .array(IbkrPaperAccountIdSchema)
      .max(10000)
      .refine((ids) => new Set(ids).size === ids.length)
      .optional(),
    baseUrl: loopback.transform((value) => new URL(value).href.replace(/\/$/, '')),
    environment: z.literal('PAPER'),
    accountIds: z
      .array(IbkrPaperAccountIdSchema)
      .min(1)
      .transform((values) => [...new Set(values)]),
  })
  .refine((x) => !x.requireSingleAccount || x.accountIds.length === 1)
  .refine(
    (v) => !v.amendmentAccountIds || v.amendmentAccountIds.every((id) => v.accountIds.includes(id)),
  )
  .refine(
    (x) =>
      !x.conversionLimits || x.conversionLimits.every((v) => x.accountIds.includes(v.accountId)),
  )
  .transform(
    ({
      baseUrl,
      environment,
      accountIds,
      amendmentAccountIds,
      conversionLimits,
      requireSingleAccount,
    }) => ({
      ...(requireSingleAccount ? { requireSingleAccount } : {}),
      ...(conversionLimits ? { conversionLimits } : {}),
      baseUrl,
      environment,
      accountIds,
      ...(amendmentAccountIds ? { amendmentAccountIds } : {}),
    }),
  );
export type IbkrPaperConfiguration = z.infer<typeof IbkrPaperConfigurationSchema>;

export const ComputerConfigurationSchema = z.strictObject({
  workspace: path.nullable().default(null),
  toolBinDir: path.optional(),
  files: z
    .strictObject({ read: z.boolean().default(true), write: z.boolean().default(true) })
    .prefault({}),
  shell: z
    .strictObject({
      enabled: z.boolean().default(true),
      write: z.boolean().default(true),
      timeoutMs: positive.max(300000).default(30000),
    })
    .prefault({}),
});
const pi = z
  .strictObject({
    enabled: z.boolean().default(false),
    provider: z.string().default(''),
    model: z.string().default(''),
    apiKeyEnv: z.string().default(''),
    timeoutMs: positive.max(3600000).default(120000),
    maxToolCalls: positive.max(1000).default(12),
    maxModelCalls: positive.max(100).default(8),
    maxTokens: positive.max(1000000).default(4096),
    maxMessages: positive.min(2).max(10000).default(300),
    // Official Pi settings remain validated by its pinned upstream schema at the host bridge.
    native: z.record(z.string(), z.unknown()).prefault({}),
  })
  .refine(
    (value) =>
      !value.enabled ||
      (value.provider.trim().length > 0 &&
        value.model.trim().length > 0 &&
        /^[A-Z][A-Z0-9_]*$/.test(value.apiKeyEnv)),
    'Enabled models require provider, model and environment reference',
  );
const providers = ProviderSettingsSchema.extend({
  predict: ProviderSettingsSchema.shape.predict.unwrap().prefault({ enabled: false }),
});
export const DeploymentConfigurationSchema = z
  .strictObject({
    notificationDelivery: PushConfigurationSchema.optional(),
    computer: ComputerConfigurationSchema.prefault({}),
    providers: providers.prefault({}),
    pi: pi.prefault({}),
    strategyMonitoring: StrategyMonitoringSettingsSchema.prefault({}),
    orderMonitoring: z
      .strictObject({
        enabled: z.boolean().default(true),
        pollMs: positive.min(5000).default(10000),
        intervalMs: positive.min(15000).max(3600000).default(30000),
        maxFailures: positive.max(10).default(5),
      })
      .prefault({}),
    scheduler: z
      .strictObject({
        enabled: z.boolean().default(false),
        pollMs: positive.default(30000),
        minIntervalMs: positive.default(60000),
      })
      .prefault({}),
    limits: z
      .strictObject({
        requestBytes: positive.default(4 * 1024 * 1024),
        textFileBytes: positive.default(1024 * 1024),
        imageBytes: positive.default(2 * 1024 * 1024),
        listLimit: positive.default(200),
        orderPreviewTtlMs: positive.default(300000),
      })
      .prefault({}),
    execution: z
      .strictObject({
        mode: z.enum(['READ_ONLY', 'LOCAL_PAPER', 'IBKR_PAPER']).default('READ_ONLY'),
        ibkr: IbkrPaperConfigurationSchema.nullable().default(null),
      })
      .prefault({}),
  })
  .refine(
    (value) => value.execution.mode !== 'IBKR_PAPER' || value.execution.ibkr !== null,
    'IBKR_PAPER requires a separately configured execution gateway',
  )
  .refine(
    (value) => independentModelKey(value.pi.apiKeyEnv, value.providers),
    'Model credentials must be separate from broker, system and application references',
  );
export type DeploymentConfiguration = z.infer<typeof DeploymentConfigurationSchema>;

/** Configuration is JSON data. Bound it before any recursive validation, without reading secrets. */
export function validateDeploymentConfiguration(
  value: unknown,
): ReturnType<typeof DeploymentConfigurationSchema.safeParse> {
  const json = parseProviderJson(value);
  return DeploymentConfigurationSchema.safeParse(json);
}
