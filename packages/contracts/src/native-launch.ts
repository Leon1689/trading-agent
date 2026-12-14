import { z } from 'zod';
import { independentModelKey, ProviderCredentialNamesSchema } from './model-credential.ts';
import { ComputerPolicySchema } from './computer-policy.ts';
import { NativeTurnScopeSchema } from './native-turn.ts';
const text = z.string().refine((value) => !value.includes('\0'));
const path = text.min(1).max(4096);
const gateway = z.object({ baseUrl: z.url().optional() }).nullable().optional();
// This is a deliberate projection of already validated deployment config, not a second settings catalog.
const selection = z
  .object({
    pi: z
      .object({
        native: z.unknown().optional(),
        provider: text.optional(),
        model: text.optional(),
        apiKeyEnv: text
          .regex(/^(?:[A-Za-z_][A-Za-z0-9_]*)?$/)
          .refine(
            (value) =>
              ![
                'HOME',
                'PATH',
                'TMPDIR',
                'NODE_OPTIONS',
                'NODE_PATH',
                'OPENSSL_CONF',
                'PI_CODING_AGENT_DIR',
              ].includes(value),
          )
          .optional(),
        maxToolCalls: z.number().int().positive().optional(),
      })
      .optional(),
    providers: ProviderCredentialNamesSchema.extend({ ibkr: gateway }).optional(),
    execution: z.object({ ibkr: gateway }).optional(),
  })
  .refine((config) => independentModelKey(config.pi?.apiKeyEnv, config.providers));
export const NativeLaunchRequestSchema = z.strictObject({
  home: path,
  computer: ComputerPolicySchema,
  config: selection,
  args: z.array(text).default([]),
  scopes: z.array(NativeTurnScopeSchema).default(['compute', 'market', 'predict']),
  env: z.record(z.string(), z.string().optional()).default({}),
  proxy: z.object({ port: z.number().int().min(1).max(65535), url: z.url() }).nullish(),
});
export type NativeLaunchRequest = z.input<typeof NativeLaunchRequestSchema>;
export const NativeStoredSettingsSchema = z.record(z.string(), z.json());
