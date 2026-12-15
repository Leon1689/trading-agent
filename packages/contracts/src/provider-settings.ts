import { isIbkrPaperAccountId } from './account-id.ts';
import { AlphaAccessSchema } from './alpha-source.ts';
import { RockflowSettingsSchema } from './rockflow-read.ts';
import { WebullAccountIdSchema, WebullEnvironmentSchema } from './webull-read.ts';
import { MoomooAccountIdSchema } from './moomoo-read.ts';
import { z } from 'zod';
import { ReadTransportSettingsSchema, parseProviderJson } from './read-transport.ts';
import type { ProviderJson } from './read-transport.ts';

const fixtureObject = z.unknown().transform((value, context): Record<string, ProviderJson> => {
  const parsed = parseProviderJson(value);
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    context.addIssue({ code: 'custom', message: 'Fixtures must be a bounded JSON object' });
    return z.NEVER;
  }
  return parsed;
});
const environmentReference = z
  .string()
  .regex(/^[A-Z_][A-Z0-9_]{0,100}$/)
  .refine(
    (name) =>
      !name.startsWith('TRADING_AGENT_PUSHOVER_') &&
      !name.startsWith('TRADING_AGENT_ROCKFLOW_') &&
      !name.startsWith('TRADING_AGENT_ALPHA_OPTIONS_'),
    'Dedicated credentials cannot be shared with other adapters',
  );
const limits = z.strictObject({
  timeoutMs: z.number().int().min(1).max(60000).default(15000),
  maxBytes: z
    .number()
    .int()
    .min(256)
    .max(16 * 1024 * 1024)
    .default(2 * 1024 * 1024),
  maxItems: z.number().int().min(1).max(5000).default(100),
  maxPages: z.number().int().min(1).max(100).default(5),
  minIntervalMs: z.number().int().min(0).max(60000).default(250),
});
export const ProviderSettingsSchema = z.strictObject({
  mode: z.enum(['live', 'synthetic']).default('live'),
  limits: limits.prefault({}),
  fixtures: fixtureObject.prefault({}),
  sec: z.strictObject({ enabled: z.boolean() }).optional(),
  alphavantage: AlphaAccessSchema.optional(),
  taifex: z.strictObject({ enabled: z.boolean() }).optional(),
  twse: z.strictObject({ enabled: z.boolean() }).optional(),
  treasury: z.strictObject({ enabled: z.boolean() }).optional(),
  federalreserve: z.strictObject({ enabled: z.boolean() }).optional(),
  fmp: z.strictObject({ apiKeyEnv: environmentReference }).optional(),
  alpaca: z
    .strictObject({
      keyEnv: environmentReference,
      secretEnv: environmentReference,
      feed: z.enum(['opra', 'indicative']),
      contractMetadata: z
        .strictObject({
          keyEnv: environmentReference,
          secretEnv: environmentReference,
        })
        .optional(),
    })
    .optional(),
  ibkr: z
    .strictObject({
      paperOnly: z.boolean().optional(),
      baseUrl: ReadTransportSettingsSchema.shape.ibkrBaseUrl
        .unwrap()
        .transform((value) => new URL(value).href.replace(/\/$/, '')),
      accountIds: z
        .array(z.string().regex(/^[A-Za-z0-9-]{1,40}$/))
        .min(1)
        .max(10000)
        .transform((ids) => [...new Set(ids)]),
    })
    .refine(
      (cfg) =>
        !cfg.paperOnly || (cfg.accountIds.length === 1 && isIbkrPaperAccountId(cfg.accountIds[0])),
      'PAPER-only reads require exactly one whitelisted simulated account',
    )
    .optional(),
  rockflow: RockflowSettingsSchema.optional(),
  moomoo: z
    .strictObject({
      accessTokenEnv: environmentReference,
      accountIds: z
        .array(MoomooAccountIdSchema)
        .min(1)
        .max(100)
        .refine((ids) => new Set(ids).size === ids.length),
      fundsCurrency: z.string().regex(/^[A-Z]{3}$/),
    })
    .optional(),
  webull: z
    .strictObject({
      appKeyEnv: environmentReference,
      appSecretEnv: environmentReference,
      accessTokenEnv: environmentReference.optional(),
      environment: WebullEnvironmentSchema,
      accountIds: z
        .array(WebullAccountIdSchema)
        .min(1)
        .max(100)
        .refine((ids) => new Set(ids).size === ids.length),
    })
    .optional(),
  predict: z.strictObject({ enabled: z.boolean() }).optional(),
});
export type ProviderSettings = z.infer<typeof ProviderSettingsSchema>;
