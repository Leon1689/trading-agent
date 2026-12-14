import type { ImageMime } from '../../contracts/src/image-bytes.ts';
import { z } from 'zod';
import { parseProviderJson } from '../../contracts/src/read-transport.ts';
import type { Message } from '@earendil-works/pi-ai';
import { NativeModelMessagesSchema } from '../../contracts/src/native-model-protocol.ts';
import { nativeImageInputs } from './image-input.ts';
import { PiRunError, redactModelMessages } from './runtime-support.ts';
import type { NativeToolInput } from './native-tool-bridge.ts';
import { checkToolSchemaRedaction } from './credential-redaction.ts';

export type CompatibilityEventSink = (event: unknown) => unknown | PromiseLike<unknown>;
export interface CompatibilityTurnRequest {
  messages?: unknown;
  message?: unknown;
  attachments?: unknown;
  tools?: unknown;
  signal?: AbortSignal;
  onEvent?: unknown;
}
const toolSchema = z.looseObject({
  name: z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/),
  label: z.string().optional(),
  description: z.string(),
  parameters: z.record(z.string(), z.unknown()),
  prepareArguments: z
    .custom<(args: unknown) => unknown>((value) => typeof value === 'function')
    .optional(),
  execute: z.custom<NativeToolInput['execute']>((value) => typeof value === 'function'),
});
const requestSchema = z.strictObject({
  message: z.string().refine((value) => new TextEncoder().encode(value).byteLength <= 1024 * 1024),
  messages: z.array(z.unknown()),
  attachments: z.unknown(),
  tools: z.array(toolSchema).max(100),
  onEvent: z.custom<CompatibilityEventSink>((value) => typeof value === 'function').optional(),
});
const forbidden =
  /(?:orders?|trades?|execution)[_.:-]?(?:confirm|submit|place|cancel|replace)|(?:confirm|submit|place|cancel|replace)[_.:-]?(?:orders?|trades?)/i;
function invalid(): never {
  throw new PiRunError(
    'INVALID_INPUT',
    'Compatibility turn contains invalid input or protocol values',
  );
}

/** Full SDK history is copied and validated; this is not the application's legacy-import path. */
export function prepareCompatibilityTurn(
  input: CompatibilityTurnRequest,
  maxMessages: number,
  apiKey: string,
): PreparedCompatibilityTurn {
  const raw = requestSchema.safeParse({
    message: input.message,
    messages: input.messages ?? [],
    attachments: input.attachments ?? [],
    tools: input.tools ?? [],
    onEvent: input.onEvent,
  });
  if (!raw.success) invalid();
  const data = raw.data;
  if (data.messages.length >= maxMessages)
    throw new PiRunError(
      'CONTEXT_LIMIT',
      'Conversation exceeds maxMessages; no history was removed',
      413,
    );
  const parsed = NativeModelMessagesSchema.safeParse(redactModelMessages(data.messages, apiKey));
  if (!parsed.success) invalid();
  const history: Message[] = parsed.data;
  if (history.length + 2 + (history[0]?.role === 'system' ? 0 : 1) > maxMessages)
    throw new PiRunError(
      'CONTEXT_LIMIT',
      'Complete history plus input exceeds maxMessages; no history was removed',
      413,
    );
  const images = nativeImageInputs(data.attachments, (code, message) => {
    throw new PiRunError(code, message);
  });
  if (!data.message.trim() && images.length === 0) invalid();
  const names = new Set<string>();
  const tools = data.tools.map((tool) => {
    if (names.has(tool.name)) invalid();
    if (forbidden.test(tool.name))
      throw new PiRunError(
        'CAPABILITY_DENIED',
        'Research tools cannot confirm or submit broker actions',
        403,
      );
    names.add(tool.name);
    // JSON metadata is detached from later caller mutation; executable capability is captured once.
    const parameters = z.record(z.string(), z.json()).safeParse(parseProviderJson(tool.parameters));
    if (!parameters.success) invalid();
    checkToolSchemaRedaction(parameters.data);
    return { ...tool, parameters: parameters.data };
  });
  return { history, message: data.message, images, tools, onEvent: data.onEvent };
}

export type CompatibilityToolInput = ReturnType<typeof prepareCompatibilityTurn>['tools'][number];

export type PreparedCompatibilityTurn = {
  history: Message[];
  message: string;
  images: { type: 'image'; data: string; mimeType: ImageMime }[];
  tools: {
    parameters: Record<string, z.core.util.JSONType>;
    name: string;
    description: string;
    execute: (
      id: string,
      args: unknown,
      signal: AbortSignal,
      update: (partial: unknown) => void,
    ) => unknown | PromiseLike<unknown>;
    label?: string | undefined;
    prepareArguments?: ((args: unknown) => unknown) | undefined;
  }[];
  onEvent: CompatibilityEventSink | undefined;
};
