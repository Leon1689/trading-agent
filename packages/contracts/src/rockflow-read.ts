import { z } from 'zod';

// These paths are host-reviewed bindings, not an assertion about unpublished broker fields.
// The executable interface is fixed. A deployment cannot add tools, URLs, arguments or credentials.
const component = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
  .refine((s) => !['constructor', 'prototype'].includes(s));
const path = z.array(component).min(1).max(6);
const profile = { account: path, environment: path };
function separate(paths: Record<string, string[]>): boolean {
  const values = Object.values(paths).map((p) => p.join('.') + '.');
  return values.every((v, i) => values.every((other, j) => i === j || !v.startsWith(other)));
}
const collection = z.strictObject({ ...profile, rows: path }).refine(separate);
export const RockflowSettingsSchema = z.strictObject({
  environment: z.literal('PAPER'),
  accountId: z.string().regex(/^[A-Za-z0-9-]{1,29}$/),
  accessTokenEnv: z.literal('TRADING_AGENT_ROCKFLOW_PAPER_TOKEN'),
  acknowledgeAllToolsGrant: z.literal(true),
  reviewedCatalogSha256: z.string().regex(/^[0-9a-f]{64}$/),
  bindings: z.strictObject({
    profile: z.strictObject(profile).refine(separate),
    positions: collection,
    assets: collection,
    position: z
      .strictObject({
        id: path,
        symbol: path,
        currency: path,
        assetClass: path,
        quantity: path,
      })
      .refine(separate),
    cash: z.strictObject({ currency: path, amount: path }).refine(separate),
  }),
});
export type RockflowSettings = z.infer<typeof RockflowSettingsSchema>;
export const RockflowTools = Object.freeze(['get_profile', 'get_positions', 'get_assets'] as const);
export type RockflowTool = (typeof RockflowTools)[number];
export const RockflowVersionSchema = z.enum(['2025-11-25', '2025-06-18', '2025-03-26']);
const base = { jsonrpc: z.literal('2.0'), id: z.string().regex(/^rf-[1-7]$/) };
export const RockflowRequestSchema = z.discriminatedUnion('method', [
  z.strictObject({
    ...base,
    method: z.literal('initialize'),
    params: z.strictObject({
      protocolVersion: z.literal('2025-11-25'),
      capabilities: z.strictObject({}),
      clientInfo: z.strictObject({
        name: z.literal('trading-agent-read'),
        version: z.literal('1.0.0'),
      }),
    }),
  }),
  z.strictObject({ jsonrpc: base.jsonrpc, method: z.literal('notifications/initialized') }),
  z.strictObject({ ...base, method: z.literal('tools/list'), params: z.strictObject({}) }),
  z.strictObject({
    ...base,
    method: z.literal('tools/call'),
    params: z.strictObject({ name: z.enum(RockflowTools), arguments: z.strictObject({}) }),
  }),
]);
export const RockflowMcpInitSchema = z.object({
  protocolVersion: RockflowVersionSchema,
  capabilities: z.object({ tools: z.object({}) }),
  serverInfo: z.object({ name: z.string().min(1).max(300), version: z.string().min(1).max(300) }),
});
const schema = z.record(z.string(), z.unknown());
export const RockflowCatalogSchema = z
  .object({
    tools: z
      .array(z.looseObject({ name: z.string().min(1).max(128), inputSchema: schema }))
      .min(3)
      .max(256),
    nextCursor: z.never().optional(),
  })
  .refine((x) => new Set(x.tools.map((t) => t.name)).size === x.tools.length);
export const RockflowReadToolSchema = z.object({
  inputSchema: z.object({
    type: z.literal('object'),
    required: z.array(z.string()).length(0).optional(),
    properties: schema.optional(),
    oneOf: z.never().optional(),
    anyOf: z.never().optional(),
    allOf: z.never().optional(),
    $ref: z.never().optional(),
    minProperties: z.literal(0).optional(),
  }),
  annotations: z
    .object({
      readOnlyHint: z.literal(true).optional(),
      destructiveHint: z.literal(false).optional(),
    })
    .optional(),
});
export const RockflowRpcResponseSchema = z.strictObject({
  jsonrpc: z.literal('2.0'),
  id: z.string(),
  result: schema,
});
export const RockflowCallSchema = z
  .object({
    isError: z.literal(false).optional(),
    structuredContent: schema.optional(),
    content: z
      .array(z.object({ type: z.literal('text'), text: z.string() }))
      .max(1)
      .optional(),
  })
  .refine((r) => r.structuredContent !== undefined || r.content?.length === 1);
export const RockflowPositionSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  symbol: z.string().regex(/^[A-Z0-9][A-Z0-9./:-]{0,31}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  assetClass: z.string().regex(/^[A-Z][A-Z0-9_]{0,29}$/),
  quantity: z.string().regex(/^-?(0|[1-9]\d{0,23})(\.\d{1,12})?$/),
});
export const RockflowCashSchema = z.strictObject({
  currency: z.string().regex(/^[A-Z]{3}$/),
  amount: z.string().regex(/^-?(0|[1-9]\d{0,23})(\.\d{1,12})?$/),
});
