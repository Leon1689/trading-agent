import { z } from 'zod';
import { COMPUTER_SCOPES } from './computer-policy.ts';

export const NATIVE_PRIVATE_SCOPES = Object.freeze([
  'trade',
  'broker',
  'ledger',
  'files',
  'portfolio',
  'resources',
  ...COMPUTER_SCOPES,
] as const);
export const NativeTurnScopeSchema = z.enum([
  'compute',
  'market',
  'predict',
  'researchWrite',
  ...NATIVE_PRIVATE_SCOPES,
]);
export type NativeTurnScope = z.infer<typeof NativeTurnScopeSchema>;
/** This is only the legacy array envelope; first import owns complete message validation. */
export const NativeTurnDataSchema = z.strictObject({
  message: z
    .string()
    .refine(
      (value) =>
        value.length <= 1024 * 1024 && new TextEncoder().encode(value).byteLength <= 1024 * 1024,
      'Message exceeds its UTF-8 byte limit.',
    ),
  messages: z.array(z.unknown()),
  scopes: z.array(NativeTurnScopeSchema),
});
