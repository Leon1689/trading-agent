import { z } from 'zod';
import { COMPUTER_SCOPES } from './computer-policy.ts';
export const ExtensionScopesSchema = z.array(
  z.enum(['compute', 'market', 'predict', 'portfolio', 'files', 'broker', 'researchWrite']),
);
// Extension metadata is separate from deployment configuration and never passed to its strict schema.
export const NativeExtensionFileSchema = z
  .object({
    dataDir: z.string().min(1).max(4096),
    extension: z
      .strictObject({
        allowedScopes: ExtensionScopesSchema.default(['compute']),
        allowedComputerScopes: z.array(z.enum(COMPUTER_SCOPES)).default([]),
      })
      .prefault({}),
  })
  .passthrough();
export const ExtensionExecutionSchema = z
  .object({ mode: z.literal('READ_ONLY').optional() })
  .passthrough();
