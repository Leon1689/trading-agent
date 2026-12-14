import { z } from 'zod';
import { isCompatibilityValue } from './compatibility.ts';
import { LegacySchemaSchema } from './legacy-operation.ts';
import type { LegacySchema } from './legacy-operation.ts';

/** Compile only the legacy schema subset, never executable JSON-Schema references or code. */
function inputSchema(node: LegacySchema): z.ZodType {
  let schema: z.ZodType;
  switch (node.type) {
    case 'object': {
      const fields: Record<string, z.ZodType> = {};
      for (const [name, value] of Object.entries(node.properties ?? {})) {
        const child = inputSchema(value);
        fields[name] = node.required?.includes(name) ? child : child.optional();
      }
      for (const name of node.required ?? []) {
        if (!fields[name]) fields[name] = z.unknown().refine((value) => value !== undefined);
      }
      const object = z.object(fields);
      const shaped = node.additionalProperties === false ? object.strict() : object.passthrough();
      schema = shaped.superRefine((value, context) => {
        for (const key of Object.keys(node.properties ?? {})) {
          if (Object.hasOwn(value, key) && value[key] === undefined)
            context.addIssue({
              code: 'custom',
              path: [key],
              message: '已提供的字段值不能是undefined',
            });
        }
      });
      break;
    }
    case 'array': {
      if (!node.items) throw new Error('兼容数组缺少元素schema。');
      schema = z.array(inputSchema(node.items)).max(20000);
      break;
    }
    case 'number': {
      let number = z.number().finite();
      if (node.minimum !== undefined) number = number.min(node.minimum);
      if (node.maximum !== undefined) number = number.max(node.maximum);
      schema = number;
      break;
    }
    case 'boolean':
      schema = z.boolean();
      break;
    case 'string':
      schema = z.string();
      break;
  }
  if (node.enum) {
    const values = node.enum;
    return schema.refine((value) => values.some((candidate) => candidate === value), '取值无效');
  }
  return schema;
}

/** Existing callers keep the void validation contract; values are not coerced or rewritten. */
export function validateLegacyInput(
  value: unknown,
  schema: unknown,
  path = 'args',
  depth = 0,
): void {
  if (!Number.isInteger(depth) || depth < 0 || !isCompatibilityValue(value, new Set(), depth))
    throw new Error(`${path}包含无效字段、非JSON值或嵌套过深`);
  if (!isCompatibilityValue(schema)) throw new Error('兼容输入schema无效');
  const metadata = LegacySchemaSchema.safeParse(schema);
  if (!metadata.success) throw new Error('兼容输入schema无效');
  const parsed = inputSchema(metadata.data).safeParse(value);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const location = [path, ...(first?.path ?? []).map(String)].join('.');
    throw new Error(`${location}输入格式或取值无效`);
  }
}
