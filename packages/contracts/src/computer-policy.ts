import { z } from 'zod';
const path = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => !value.includes('\0'));
export const ComputerContextSchema = z.strictObject({
  workspace: path.optional(),
  protectedPaths: z.array(path).max(1000).default([]),
  sourceRoot: path.optional(),
  defaultToolBinDir: path,
});
export const ComputerPolicySchema = z.strictObject({
  workspace: path,
  toolBinDir: path,
  files: z.strictObject({ read: z.boolean(), write: z.boolean() }),
  shell: z.strictObject({
    enabled: z.boolean(),
    write: z.boolean(),
    timeoutMs: z.number().int().min(1).max(300000),
  }),
  protectedPaths: z.array(path),
});
export const SandboxRuntimeSchema = z.strictObject({
  supportFiles: z.array(path).max(32).optional(),
  worker: path,
  moduleRoot: path,
  execPath: path,
});
export const COMPUTER_SCOPES = ['localRead', 'localWrite', 'shell'] as const;
export type ComputerPolicy = z.infer<typeof ComputerPolicySchema>;
export type ComputerContext = z.input<typeof ComputerContextSchema>;
export type SandboxRuntime = z.infer<typeof SandboxRuntimeSchema>;
