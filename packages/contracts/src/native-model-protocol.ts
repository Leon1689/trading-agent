import { z } from 'zod';

// Pinned SDK 1.6.0 message protocol. Additional provider metadata is retained, not stripped.
const finite = z.number().finite();
const json = z.json();
const object = z.record(z.string(), json);
const text = z.looseObject({
  type: z.literal('text'),
  text: z.string(),
  textSignature: z.string().optional(),
});
const image = z.looseObject({
  type: z.literal('image'),
  data: z.string(),
  mimeType: z.string(),
});
const thinking = z.looseObject({
  type: z.literal('thinking'),
  thinking: z.string(),
  thinkingSignature: z.string().optional(),
  redacted: z.boolean().optional(),
});
const toolCall = z.looseObject({
  type: z.literal('toolCall'),
  id: z.string(),
  name: z.string(),
  arguments: object,
  thoughtSignature: z.string().optional(),
  namespace: z.string().optional(),
  argumentsError: z.string().optional(),
});
const usage = z.looseObject({
  input: finite,
  output: finite,
  cacheRead: finite,
  cacheWrite: finite,
  cacheWrite1h: finite.optional(),
  reasoning: finite.optional(),
  totalTokens: finite,
  cost: z.looseObject({
    input: finite,
    output: finite,
    cacheRead: finite,
    cacheWrite: finite,
    total: finite,
    totalFromProvider: z.boolean().optional(),
  }),
});
const diagnostic = z.looseObject({
  type: z.string(),
  timestamp: finite,
  error: z
    .looseObject({
      name: z.string().optional(),
      message: z.string(),
      stack: z.string().optional(),
      code: z.union([z.string(), finite]).optional(),
    })
    .optional(),
  details: object.optional(),
});
const constrainedSampling = z.union([
  z.literal(false),
  z.looseObject({ type: z.literal('json_schema'), strict: z.enum(['prefer', 'require']) }),
  z.looseObject({
    type: z.literal('grammar'),
    variants: z.looseObject({
      openai_lark: z.string().optional(),
      openai_regex: z.string().optional(),
    }),
  }),
]);
const tool = z.looseObject({
  name: z.string(),
  description: z.string(),
  // SDK Tool's type requires an object; boolean JSON schemas have equivalent object forms.
  parameters: z.union([
    z.record(z.string(), z.unknown()),
    z.boolean().transform((value) => (value ? {} : { not: {} })),
  ]),
  constrainedSampling: constrainedSampling.optional(),
});
export const NativeAssistantMessageSchema = z.looseObject({
  role: z.literal('assistant'),
  content: z.array(z.discriminatedUnion('type', [text, thinking, toolCall])),
  api: z.string(),
  provider: z.string(),
  model: z.string(),
  responseModel: z.string().optional(),
  responseId: z.string().optional(),
  providerThinkingLevel: z.string().optional(),
  thinkingLevel: z.enum(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
  diagnostics: z.array(diagnostic).optional(),
  usage,
  stopReason: z.enum(['pending', 'stop', 'length', 'toolUse', 'error', 'aborted', 'deferred']),
  deferred: z
    .looseObject({
      provider: z.string(),
      modelId: z.string(),
      api: z.string(),
      id: z.string(),
      expiresAt: finite.optional(),
      pollAfterMs: finite.optional(),
      data: json.optional(),
    })
    .optional(),
  errorMessage: z.string().optional(),
  rawStopReason: z.string().optional(),
  endTurn: z.boolean().optional(),
  timestamp: finite,
  durationMs: finite.optional(),
});
export const NativeModelMessageSchema = z.discriminatedUnion('role', [
  z.looseObject({
    role: z.literal('system'),
    content: z.union([z.string(), z.array(text)]),
    sections: z.record(z.string(), z.union([z.string(), z.null()])).optional(),
    toolsAdded: z.array(tool).optional(),
    toolsRemoved: z.array(z.looseObject({ name: z.string() })).optional(),
    timestamp: finite,
  }),
  z.looseObject({
    role: z.literal('user'),
    content: z.union([z.string(), z.array(z.discriminatedUnion('type', [text, image]))]),
    timestamp: finite,
  }),
  NativeAssistantMessageSchema,
  z.looseObject({
    role: z.literal('toolResult'),
    toolCallId: z.string(),
    toolName: z.string(),
    content: z.array(z.discriminatedUnion('type', [text, image])),
    details: json.optional(),
    usage: usage.optional(),
    nestedCalls: z
      .looseObject({
        calls: z.array(
          z.looseObject({
            id: z.string(),
            name: z.string(),
            arguments: object.optional(),
            argumentsBytes: finite.optional(),
            status: z.enum(['ok', 'error', 'unfinished']),
            durationMs: finite.optional(),
            error: z.string().optional(),
          }),
        ),
        complete: z.boolean(),
      })
      .optional(),
    isError: z.boolean(),
    timestamp: finite,
    durationMs: finite.optional(),
  }),
]);
export const NativeModelMessagesSchema = z.array(NativeModelMessageSchema);
const partial = { partial: NativeAssistantMessageSchema };
const indexed = { ...partial, contentIndex: finite };
export const NativeModelEventSchema = z.discriminatedUnion('type', [
  z.looseObject({ type: z.literal('start'), ...partial }),
  z.looseObject({ type: z.literal('text_start'), ...indexed }),
  z.looseObject({ type: z.literal('text_delta'), ...indexed, delta: z.string() }),
  z.looseObject({ type: z.literal('text_end'), ...indexed, content: z.string() }),
  z.looseObject({ type: z.literal('thinking_start'), ...indexed }),
  z.looseObject({ type: z.literal('thinking_delta'), ...indexed, delta: z.string() }),
  z.looseObject({ type: z.literal('thinking_end'), ...indexed, content: z.string() }),
  z.looseObject({ type: z.literal('toolcall_start'), ...indexed }),
  z.looseObject({ type: z.literal('toolcall_delta'), ...indexed, delta: z.string() }),
  z.looseObject({ type: z.literal('toolcall_end'), ...indexed, toolCall }),
  z.looseObject({
    type: z.literal('done'),
    reason: z.enum(['stop', 'length', 'toolUse', 'deferred']),
    message: NativeAssistantMessageSchema,
  }),
  z.looseObject({
    type: z.literal('error'),
    reason: z.enum(['aborted', 'error']),
    error: NativeAssistantMessageSchema,
  }),
]);
