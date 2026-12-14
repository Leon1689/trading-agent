import type { ImageMime } from '../../contracts/src/image-bytes.ts';
import { z } from 'zod';
import { NativeTurnDataSchema } from '../../contracts/src/native-turn.ts';
import type { NativeTurnScope } from '../../contracts/src/native-turn.ts';
import {
  COMPUTER_TOOL_GRANTS,
  ComputerToolNameSchema,
} from '../../contracts/src/computer-execution.ts';
import type { ComputerToolName } from '../../contracts/src/computer-execution.ts';
import { nativeImageInputs } from './image-input.ts';
import type { NativeToolInput } from './native-tool-bridge.ts';
import { PiRunError } from './runtime-support.ts';
import { checkToolSchemaRedaction } from './credential-redaction.ts';

const forbidden =
  /^(?:bash|read|write|edit|grep|find|ls|powershell|shell|exec|codemode|tool_search)$|(?:orders?|trades?|execution)[_.:-]?(?:confirm|submit|place|cancel|replace)|(?:confirm|submit|place|cancel|replace)[_.:-]?(?:orders?|trades?)/i;
const toolSchema = z.looseObject({
  name: z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/),
  label: z.string().optional(),
  description: z.string(),
  // TypeBox owns the schema semantics. Preserve every object keyword and nested value.
  // A true schema was accepted by the old host; malformed primitive/array envelopes are refused.
  parameters: z.union([z.record(z.string(), z.unknown()), z.literal(true)]),
  execute: z.custom<NativeToolInput['execute']>((value) => typeof value === 'function'),
});
type EventSink = (event: unknown) => unknown | PromiseLike<unknown>;
const sinkSchema = z.custom<EventSink>((value) => typeof value === 'function').optional();
function invalid(message: string): never {
  throw new PiRunError('INVALID_INPUT', message);
}

/** Typed turn boundary, with no filesystem, provider, execution or approval port. */
export function prepareNativeTurnInput(
  input: {
    message: unknown;
    messages: unknown;
    scopes: unknown;
    attachments: unknown;
    tools: unknown;
    onEvent: unknown;
  },
  supportsImages: boolean,
): PreparedNativeTurn {
  const data = NativeTurnDataSchema.safeParse({
    message: input.message,
    messages: input.messages,
    scopes: input.scopes,
  });
  if (!data.success) invalid('Message, legacy transcript or data scopes are invalid');
  const images = nativeImageInputs(input.attachments, (code, message) => {
    throw new PiRunError(code, message);
  });
  if (!data.data.message.trim() && !images.length) invalid('A question or image is required');
  if (images.length && !supportsImages)
    throw new PiRunError('UNSUPPORTED_INPUT', 'The configured model does not accept images');
  const sink = sinkSchema.safeParse(input.onEvent);
  if (!sink.success) invalid('onEvent must be a function');
  const definitions = z.array(toolSchema).max(100).safeParse(input.tools);
  if (!definitions.success) invalid('A bounded list of valid domain tool definitions is required');
  const names = new Set<string>();
  const tools: NativeToolInput[] = definitions.data.map((tool) => {
    if (names.has(tool.name)) invalid('Duplicate domain tool definition');
    if (forbidden.test(tool.name))
      throw new PiRunError(
        'CAPABILITY_DENIED',
        'External tool definitions may not replace official builtins or add order execution',
        403,
      );
    names.add(tool.name);
    checkToolSchemaRedaction(tool.parameters);
    return tool;
  });
  return { ...data.data, images, tools, onEvent: sink.data };
}

/** Retain configured native definitions while checking each separate computer grant. */
export function nativeToolsForTurn(
  configured: readonly ComputerToolName[],
  scopes: readonly NativeTurnScope[],
): ComputerToolName[] {
  const names = z.array(ComputerToolNameSchema).safeParse(configured);
  if (!names.success) invalid('Configured native tool names are invalid');
  const allowed: readonly string[] = scopes;
  return names.data.filter((name) => allowed.includes(COMPUTER_TOOL_GRANTS[name]));
}

export type PreparedNativeTurn = {
  images: { type: 'image'; data: string; mimeType: ImageMime }[];
  tools: NativeToolInput[];
  onEvent: EventSink | undefined;
  message: string;
  messages: unknown[];
  scopes: NativeTurnScope[];
};
