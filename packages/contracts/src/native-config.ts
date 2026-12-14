import { z } from 'zod';

const path = z
  .string()
  .min(1)
  .refine((value) => !value.includes('\0'));
const paths = z.array(path).default([]);
export const NativeResourcesSchema = z.strictObject({
  enabled: z.boolean().default(true),
  contextFiles: z.boolean().default(true),
  skills: z.boolean().default(true),
  prompts: z.boolean().default(true),
  themes: z.boolean().default(true),
  extensions: z.boolean().default(true),
  mcp: z.boolean().default(true),
  skillPaths: paths,
  promptPaths: paths,
  themePaths: paths,
  extensionPaths: paths,
});
export const NativePermissionsSchema = z.strictObject({
  readPaths: paths,
  writePaths: paths,
  network: z
    .array(
      z
        .string()
        .regex(/^([a-zA-Z0-9.-]+):([1-9][0-9]{0,4})$/)
        .refine((value) => Number(value.split(':').at(-1)) <= 65535),
    )
    .default([]),
  loopbackListenPorts: z.array(z.number().int().min(1024).max(65535)).default([]),
  processExecution: z.boolean().default(false),
  clipboard: z.boolean().default(false),
});
const environmentKey = z
  .string()
  .regex(/^PI_[A-Z0-9_]+$/)
  .refine(
    (key) =>
      ![
        'PI_CODING_AGENT_DIR',
        'PI_CODING_AGENT_SESSION_DIR',
        'PI_PACKAGE_DIR',
        'PI_TRADING_CONFIG',
      ].includes(key),
  );
export const NativeConfigurationSchema = z.strictObject({
  agentDir: path.nullable().default(null),
  settingsSource: z.enum(['memory', 'files']).default('memory'),
  // The pinned official schema validates these keys; never replace it with a reduced local list.
  settings: z.record(z.string(), z.unknown()).default({}),
  resources: NativeResourcesSchema.prefault({}),
  permissions: NativePermissionsSchema.prefault({}),
  tools: z
    .array(z.enum(['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls', 'powershell']))
    .default(['read', 'bash', 'edit', 'write']),
  expandPromptTemplates: z.boolean().default(true),
  environment: z.record(environmentKey, z.string()).default({}),
});
export type NativeConfiguration = z.infer<typeof NativeConfigurationSchema>;
