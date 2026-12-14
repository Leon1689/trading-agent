import { z } from 'zod';
import { independentModelKey } from './model-credential.ts';
const limit = (min: number, max: number): z.ZodNumber => z.number().int().safe().min(min).max(max);
const text = z.string().refine((value) => value.trim().length > 0);
const fields = {
  provider: z.string().optional(),
  model: z.string().optional(),
  apiKeyEnv: z.string().optional(),
  timeoutMs: limit(1, 3600000).optional(),
  maxToolCalls: limit(0, 1000).optional(),
  maxModelCalls: limit(1, 100).optional(),
  maxTokens: limit(1, 1000000).optional(),
  maxMessages: limit(2, 10000).optional(),
  // The native adapter still validates this with the complete official configuration schema.
  native: z.record(z.string(), z.unknown()).optional(),
};
export const DisabledPiRunnerSchema = z.strictObject({ ...fields, enabled: z.literal(false) });
const enabled = z.strictObject({
  ...fields,
  enabled: z.literal(true),
  provider: text,
  model: text,
  apiKeyEnv: z
    .string()
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
    .refine((value) => independentModelKey(value)),
  timeoutMs: limit(1, 3600000),
  maxToolCalls: limit(0, 1000),
  maxModelCalls: limit(1, 100),
  maxTokens: limit(1, 1000000),
  maxMessages: limit(2, 10000),
});
export const PiRunnerConfigurationSchema = z.union([DisabledPiRunnerSchema, enabled]);
export const NativeRunnerConfigurationSchema = z.union([
  DisabledPiRunnerSchema,
  enabled.extend({
    timeoutMs: enabled.shape.timeoutMs.default(120000),
    maxToolCalls: enabled.shape.maxToolCalls.default(12),
    maxModelCalls: enabled.shape.maxModelCalls.default(8),
    maxTokens: enabled.shape.maxTokens.default(4096),
    maxMessages: enabled.shape.maxMessages.default(300),
  }),
]);
export const NativeScopeHistorySchema = z.looseObject({
  privateScopes: z.array(z.string().min(1)).max(1000).optional(),
});
