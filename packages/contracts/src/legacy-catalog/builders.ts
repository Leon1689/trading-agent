import type {
  LegacyExample,
  LegacyKind,
  LegacyOperation,
  LegacySchema,
  LegacyScope,
} from '../legacy-operation.ts';
export const str = (description: string, extra: Pick<LegacySchema, 'enum'> = {}): LegacySchema => ({
  type: 'string',
  description,
  ...extra,
});
export const num = (
  description: string,
  extra: Pick<LegacySchema, 'minimum' | 'maximum'> = {},
): LegacySchema => ({ type: 'number', description, ...extra });
export const obj = (description: string): LegacySchema => ({
  type: 'object',
  description,
  additionalProperties: true,
});
export const arr = (
  description: string,
  items: LegacySchema = { type: 'object', additionalProperties: true },
): LegacySchema => ({ type: 'array', description, items });
export const bool = (description: string): LegacySchema => ({ type: 'boolean', description });
export function op(
  operation: string,
  title: string,
  group: string,
  kind: LegacyKind,
  scope: LegacyScope,
  properties: Record<string, LegacySchema> = {},
  required: string[] = [],
  example: LegacyExample = {},
  model = false,
): LegacyOperation {
  return {
    operation,
    title,
    description: title,
    group,
    kind,
    scope,
    model,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    example,
  };
}
