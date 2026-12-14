import { AccessScopeSchema as scope } from './access-scopes.ts';
import { DiagnosticIdSchema } from './task-diagnostics.ts';
import { z } from 'zod';
export const CompatibilityContextSchema = z
  .object({
    actor: z.enum(['human', 'model']).default('human'),
    allowedScopes: z.array(scope).default(['market', 'compute', 'predict']),
    traceId: DiagnosticIdSchema.max(128),
    taskId: DiagnosticIdSchema,
    signal: z.custom<AbortSignal>((value) => value instanceof AbortSignal).optional(),
    chatId: z.string().optional(),
    sourceMessage: z.string().optional(),
  })
  .strict();
export const CompatibilityCatalogSchema = z.array(
  z.object({
    operation: z.string().min(1),
    kind: z.enum(['read', 'write', 'compute', 'human']),
    scope,
    requiredScopes: z.array(scope).optional(),
    model: z.boolean(),
    inputSchema: z.record(z.string(), z.unknown()),
  }),
);
export const CompatibilityInputSchema = z.record(z.string(), z.unknown());
export const CompatibilityIdSchema = z.string().min(1);
export const CompatibilityObjectSchema = z.record(z.string(), z.unknown());

/** Scan before schema validation/hashing so open legacy fields cannot carry cyclic/non-JSON data. */
export function isCompatibilityValue(
  value: unknown,
  ancestors = new Set<object>(),
  depth = 0,
): boolean {
  if (depth > 20) return false;
  if (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  )
    return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || ancestors.has(value)) return false;
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    return false;
  const entries = Object.entries(value);
  if (entries.length > 20000) return false;
  ancestors.add(value);
  const valid = entries.every(
    ([key, item]) =>
      !['__proto__', 'constructor', 'prototype'].includes(key) &&
      isCompatibilityValue(item, ancestors, depth + 1),
  );
  ancestors.delete(value);
  return valid;
}
