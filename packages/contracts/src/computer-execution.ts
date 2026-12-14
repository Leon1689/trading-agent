import { z } from 'zod';
import { NativeConfigurationSchema } from './native-config.ts';
import { parseProviderJson } from './bounded-json.ts';

export const ComputerToolNameSchema = NativeConfigurationSchema.shape.tools.removeDefault().element;
export type ComputerToolName = z.infer<typeof ComputerToolNameSchema>;
export const ComputerExecutionOptionsSchema = z.strictObject({
  scopes: z.array(z.string()).default([]),
  signal: z.instanceof(AbortSignal).optional(),
  names: z.array(ComputerToolNameSchema).default(['read', 'bash', 'edit', 'write']),
});
export type ComputerExecutionOptions = z.input<typeof ComputerExecutionOptionsSchema>;
const argumentsSchema = z.looseObject({
  path: z.string().optional(),
  timeout: z.number().finite().optional(),
});
/** Preserve upstream argument fields; the SDK owns each complete parameter schema. */
export function parseComputerArguments(input: unknown): {
  [x: string]: unknown;
  path?: string | undefined;
  timeout?: number | undefined;
} {
  const json = parseProviderJson(input);
  return argumentsSchema.parse(json);
}
export const ComputerToolResultSchema = z.looseObject({
  content: z.array(
    z.union([
      z.looseObject({ type: z.literal('text'), text: z.string() }),
      z.looseObject({ type: z.literal('image'), data: z.string(), mimeType: z.string() }),
    ]),
  ),
  details: z.json().optional(),
  structuredContent: z.json().optional(),
  isError: z.boolean().optional(),
  terminate: z.boolean().optional(),
});
export type ComputerToolResult = z.infer<typeof ComputerToolResultSchema>;
export const ComputerWorkerReplySchema = z.union([
  z.strictObject({ result: ComputerToolResultSchema }),
  z.strictObject({
    error: z.strictObject({
      code: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/),
      message: z.string().max(2000),
    }),
  }),
]);
export interface ComputerExecutor {
  execute(
    name: ComputerToolName,
    id: string,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<ComputerToolResult>;
}
export const COMPUTER_TOOL_GRANTS: Readonly<Record<ComputerToolName, string>> = Object.freeze({
  read: 'localRead',
  write: 'localWrite',
  edit: 'localWrite',
  bash: 'shell',
  powershell: 'shell',
  grep: 'localRead',
  find: 'localRead',
  ls: 'localRead',
});

export const ComputerWorkerRequestSchema = z.strictObject({
  name: ComputerToolNameSchema,
  id: z.string().min(1).max(4096),
  workspace: z
    .string()
    .min(1)
    .max(4096)
    .refine((value) => !value.includes('\0')),
  args: z.unknown().transform(parseComputerArguments),
});
export type ComputerWorkerRequest = z.infer<typeof ComputerWorkerRequestSchema>;
