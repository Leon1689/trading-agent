import { z } from 'zod';
import { isCompatibilityValue } from './compatibility.ts';

export type LegacyKind = 'read' | 'compute' | 'write' | 'human';
export type LegacyScope =
  | 'market'
  | 'compute'
  | 'predict'
  | 'portfolio'
  | 'files'
  | 'ledger'
  | 'broker'
  | 'trade'
  | 'researchWrite';
export type LegacyValue =
  string | number | boolean | null | LegacyValue[] | { [key: string]: LegacyValue };
export type LegacyExample = Record<string, LegacyValue>;
export interface LegacySchema {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description?: string;
  properties?: Record<string, LegacySchema>;
  required?: string[];
  additionalProperties?: boolean;
  minimum?: number;
  maximum?: number;
  enum?: (string | number | boolean | null)[];
  items?: LegacySchema;
}
export interface LegacyOperation {
  operation: string;
  title: string;
  description: string;
  english?: string;
  group: string;
  kind: LegacyKind;
  scope: LegacyScope;
  requiredScopes?: LegacyScope[];
  /** Historical compatibility permission flag. This is NOT the model task registry. */
  model: boolean;
  inputSchema: LegacySchema;
  example: LegacyExample;
}

export const LegacySchemaSchema: z.ZodType<LegacySchema> = z.lazy(() =>
  z
    .strictObject({
      type: z.enum(['string', 'number', 'boolean', 'object', 'array']),
      description: z.string().optional(),
      properties: z.record(z.string(), LegacySchemaSchema).optional(),
      required: z.array(z.string()).optional(),
      additionalProperties: z.boolean().optional(),
      minimum: z.number().finite().optional(),
      maximum: z.number().finite().optional(),
      enum: z.array(z.union([z.string(), z.number().finite(), z.boolean(), z.null()])).optional(),
      items: LegacySchemaSchema.optional(),
    })
    .refine(
      (node) => node.type !== 'array' || node.items !== undefined,
      'Array metadata requires an item schema',
    )
    .refine(
      (node) =>
        node.minimum === undefined || node.maximum === undefined || node.minimum <= node.maximum,
      'Invalid numeric metadata range',
    ),
);
const scope = z.enum([
  'market',
  'compute',
  'predict',
  'portfolio',
  'files',
  'ledger',
  'broker',
  'trade',
  'researchWrite',
]);
export const LegacyOperationSchema: z.ZodType<LegacyOperation> = z
  .strictObject({
    operation: z.string().min(1),
    title: z.string().min(1),
    description: z.string(),
    english: z.string().optional(),
    group: z.string().min(1),
    kind: z.enum(['read', 'compute', 'write', 'human']),
    scope,
    requiredScopes: z.array(scope).optional(),
    model: z.boolean(),
    inputSchema: LegacySchemaSchema.refine((value) => value.type === 'object'),
    example: z.record(z.string(), z.json()),
  })
  .refine(
    (value) => value.kind !== 'human' || !value.model,
    'Human operations cannot grant model access',
  );

export function validateLegacyCatalog(input: unknown): LegacyOperation[] {
  if (!isCompatibilityValue(input)) throw new Error('兼容目录包含非JSON值或无效嵌套。');
  const entries = z.array(LegacyOperationSchema).parse(input);
  const names = new Set<string>();
  for (const entry of entries) {
    if (names.has(entry.operation)) throw new Error('兼容目录操作重复。');
    names.add(entry.operation);
  }
  return entries;
}
