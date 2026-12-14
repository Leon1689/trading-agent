import { z } from 'zod';
import { parseProviderJson } from './bounded-json.ts';
import { ComputerToolResultSchema } from './computer-execution.ts';

export const NATIVE_BRIDGE = 'pi-trading-v1';
const invocationId = z.string().min(1).max(100);
const envelope = { bridge: z.literal(NATIVE_BRIDGE) };
export const NativeBridgeMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...envelope, type: z.literal('ready') }),
  z.strictObject({ ...envelope, type: z.literal('turn') }),
  z.strictObject({ ...envelope, type: z.literal('cancel'), id: invocationId }),
  z.strictObject({
    ...envelope,
    type: z.literal('tool'),
    id: invocationId,
    name: z.string().min(1).max(200),
    args: z.record(z.string(), z.json()),
  }),
]);

/** Retain serializable upstream metadata, including prompt hints and future descriptor fields. */
export const NativeToolDescriptorSchema = z.looseObject({
  name: z.string().min(1).max(200),
  label: z.string(),
  description: z.string(),
  parameters: z.record(z.string(), z.json()),
});
export const NativeBridgeConfigurationSchema = z.strictObject({
  scopes: z.array(z.string()),
  policy: z.string(),
  modelAuth: z.strictObject({ provider: z.string(), apiKeyEnv: z.string() }).nullable(),
  maxToolCalls: z.number().int().min(1),
});
export const NativeBridgeReplySchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...envelope,
    type: z.literal('init'),
    tools: z.array(NativeToolDescriptorSchema),
    scopes: z.array(z.string()),
    policy: z.string(),
    modelAuth: NativeBridgeConfigurationSchema.shape.modelAuth,
  }),
  z.strictObject({
    ...envelope,
    type: z.literal('result'),
    id: invocationId,
    result: ComputerToolResultSchema,
  }),
]);
export type NativeBridgeReply = z.infer<typeof NativeBridgeReplySchema>;

export const NativeHistoryScopesSchema = z.object({
  privateScopes: z.array(z.string().min(1)),
});

/** Replies can carry a complete 4 MiB worker envelope plus IPC metadata. */
export function parseNativeBridgeReply(input: unknown): NativeBridgeReply | null {
  try {
    const json = parseProviderJson(input);
    if (json === null || new TextEncoder().encode(JSON.stringify(json)).length > 8 * 1024 * 1024)
      return null;
    const result = NativeBridgeReplySchema.safeParse(json);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Bound before recursive schema validation. IPC uses JSON; no functions or cyclic objects. */
export function parseNativeBridgeMessage(
  input: unknown,
): z.output<typeof NativeBridgeMessageSchema> | null {
  try {
    const json = parseProviderJson(input);
    if (json === null) return null;
    if (new TextEncoder().encode(JSON.stringify(json)).length > 4 * 1024 * 1024) return null;
    const parsed = NativeBridgeMessageSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** A malformed invocation can only receive an error on a valid correlation ID. */
export function nativeInvocationId(input: unknown): string | null {
  const parsed = z
    .looseObject({ ...envelope, type: z.literal('tool'), id: invocationId })
    .safeParse(input);
  return parsed.success ? parsed.data.id : null;
}
