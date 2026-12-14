import { PiRunError } from '../../contracts/src/pi-runtime-error.ts';

const SECRET_FIELD =
  /^(?:api[_-]?key|authorization|password|secret|credentials?|access[_-]?token|refresh[_-]?token)$/i;
const schemaMaps = new Set(['$defs', 'definitions', 'dependentSchemas']);
const propertyMaps = new Set(['properties', 'patternProperties']);
const schemaLists = new Set(['allOf', 'anyOf', 'oneOf', 'prefixItems']);
const childSchemas = new Set([
  'additionalProperties',
  'unevaluatedProperties',
  'additionalItems',
  'unevaluatedItems',
  'contains',
  'propertyNames',
  'not',
  'if',
  'then',
  'else',
  'contentSchema',
]);
const literals = new Set(['default', 'const', 'enum', 'examples']);
type Scope =
  | 'data'
  | 'messages'
  | 'message'
  | 'tools'
  | 'tool'
  | 'schema'
  | 'schemaMap'
  | 'propertyMap'
  | 'schemaList'
  | 'names';

/** One bounded traversal. Schema handling applies only to system.toolsAdded declarations. */
function project(value: unknown, key: string, field: string, root: Scope): unknown {
  const ancestors = new Set<object>();
  let nodes = 0;
  function visit(
    input: unknown,
    name: string,
    depth: number,
    scope: Scope,
    sensitive = false,
  ): unknown {
    if (++nodes > 500000 || depth > 128)
      throw new PiRunError('INVALID_INPUT', 'Runtime value exceeds structural limits');
    if (scope === 'data' && SECRET_FIELD.test(name)) return '[REDACTED]';
    if (typeof input === 'string') return key ? input.split(key).join('[REDACTED]') : input;
    if (!input || typeof input !== 'object') return input;
    if (ancestors.has(input))
      throw new PiRunError('INVALID_INPUT', 'Runtime value must not contain cycles');
    ancestors.add(input);
    try {
      if (Array.isArray(input)) {
        const child =
          scope === 'messages'
            ? 'message'
            : scope === 'tools'
              ? 'tool'
              : scope === 'schemaList'
                ? 'schema'
                : 'data';
        return input.map((item) => visit(item, '', depth + 1, child, sensitive));
      }
      return Object.fromEntries(
        Object.entries(input).map(([name, item]) => {
          let child: Scope = 'data';
          let secretProperty = sensitive;
          if (
            scope === 'message' &&
            'role' in input &&
            input.role === 'system' &&
            name === 'toolsAdded'
          )
            child = 'tools';
          if (scope === 'tool' && (name === 'parameters' || name === 'outputSchema'))
            child = 'schema';
          if (scope === 'schema') {
            if (sensitive && literals.has(name) && item !== undefined)
              throw new PiRunError(
                'INVALID_INPUT',
                'A credential property schema must not embed literal credentials; use separately configured credentials',
              );
            if (schemaMaps.has(name)) child = 'schemaMap';
            else if (propertyMaps.has(name)) child = 'propertyMap';
            else if (schemaLists.has(name)) child = 'schemaList';
            else if (childSchemas.has(name)) child = 'schema';
            else if (name === 'items') child = Array.isArray(item) ? 'schemaList' : 'schema';
            else if (name === 'dependencies') child = 'schemaMap';
            else if (name === 'dependentRequired') child = 'names';
          }
          if (scope === 'schemaMap' || scope === 'propertyMap') {
            child = Array.isArray(item) ? 'data' : 'schema';
            secretProperty ||= scope === 'propertyMap' && SECRET_FIELD.test(name);
            // Dependency arrays contain property names, not credential data.
            return [name, visit(item, '', depth + 1, child, secretProperty)];
          }
          if (scope === 'names') return [name, visit(item, '', depth + 1, 'data')];
          return [name, visit(item, name, depth + 1, child, secretProperty)];
        }),
      );
    } finally {
      ancestors.delete(input);
    }
  }
  return visit(value, field, 0, root);
}

/** General data keeps the existing secret-field and exact-key redaction policy. */
export function redactCredential(value: unknown, key: string, field = ''): unknown {
  return project(value, key, field, 'data');
}

/** Preserve structural property definitions, never exemption-shaped user/tool payloads. */
export function redactModelMessages(value: unknown, key: string): unknown {
  return project(value, key, '', 'messages');
}

/** Preflight confidentiality/structural bounds; the SDK still owns full schema semantics. */
export function checkToolSchemaRedaction(schema: unknown): void {
  project(schema, '', '', 'schema');
}
