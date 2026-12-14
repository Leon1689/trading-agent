import test from 'node:test';
import assert from 'node:assert/strict';
import { redactCredential, redactModelMessages } from '../../agent-runtime/src/runtime-support.ts';
import { createNativeModelProjection } from '../../agent-runtime/src/native-model-projection.ts';
const key = 'synthetic-provider-key-never-used';
const transcript = (parameters) => [
  {
    role: 'system',
    content: '',
    timestamp: 1,
    toolsAdded: [{ name: 'schema_fixture', description: 'Test only', parameters }],
  },
];
const projected = (parameters) =>
  createNativeModelProjection(key).messages(transcript(parameters))[0].toolsAdded[0].parameters;

test('generic data redaction is unchanged, copied, bounded and independent of schema-shaped payloads', () => {
  const data = {
    authorization: { scopes: ['read'] },
    password: 'other-secret',
    api_key: key,
    normal: key,
    nested: { credentials: ['x'], retained: 0 },
  };
  const before = structuredClone(data);
  assert.deepEqual(redactCredential(data, key), {
    authorization: '[REDACTED]',
    password: '[REDACTED]',
    api_key: '[REDACTED]',
    normal: '[REDACTED]',
    nested: { credentials: '[REDACTED]', retained: 0 },
  });
  assert.deepEqual(data, before);
  assert.equal(redactCredential('opaque', key, 'authorization'), '[REDACTED]');
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => redactModelMessages([cyclic], key), { code: 'INVALID_INPUT' });
  let deep = {};
  for (let i = 0; i < 130; i++) deep = { nested: deep };
  assert.throws(() => redactModelMessages([deep], key), { code: 'INVALID_INPUT' });
});

test('system tool schemas keep sensitive-named property definitions, references and dependencies intact', () => {
  const schema = {
    type: 'object',
    properties: {
      authorization: {
        type: 'object',
        properties: { enabled: { type: 'boolean' } },
        required: ['enabled'],
      },
      apiKey: { type: 'string' },
      password: false,
    },
    required: ['authorization'],
    additionalProperties: false,
    $defs: { credentials: { type: 'string' } },
    definitions: { secret: { type: 'number' } },
    dependentRequired: { apiKey: ['authorization'] },
    dependencies: {
      authorization: ['apiKey'],
      password: { properties: { secret: { type: 'string' } } },
    },
    dependentSchemas: { authorization: { properties: { refresh_token: { type: 'string' } } } },
    patternProperties: { '^regular$': { type: 'number' } },
  };
  assert.deepEqual(projected(schema), schema);
  const copy = projected(schema);
  copy.properties.apiKey.type = 'number';
  assert.equal(schema.properties.apiKey.type, 'string');
});

test('schema child keywords retain definitions through combinations, conditions and array tuples', () => {
  const leaf = { type: 'object', properties: { authorization: { type: 'string' } } };
  const schema = {
    allOf: [leaf],
    anyOf: [leaf, false],
    oneOf: [leaf],
    if: leaf,
    then: leaf,
    else: leaf,
    not: leaf,
    items: [leaf],
    prefixItems: [leaf],
    additionalItems: leaf,
    additionalProperties: leaf,
    unevaluatedItems: leaf,
    unevaluatedProperties: leaf,
    contains: leaf,
    propertyNames: leaf,
    contentSchema: leaf,
  };
  assert.deepEqual(projected(schema), schema);
  assert.deepEqual(projected({ items: leaf }), { items: leaf });
});

test('schema literal data and metadata still redact secret fields and the exact configured key', () => {
  const schema = {
    type: 'object',
    description: `description ${key}`,
    properties: {
      record: { type: 'object', default: { authorization: 'do-not-send', retained: 1 } },
    },
    examples: [{ apiKey: 'do-not-send', retained: 2 }],
    customMetadata: { password: 'do-not-send' },
  };
  const result = projected(schema);
  assert.equal(result.description, 'description [REDACTED]');
  assert.deepEqual(result.properties.record.default, { authorization: '[REDACTED]', retained: 1 });
  assert.deepEqual(result.examples, [{ apiKey: '[REDACTED]', retained: 2 }]);
  assert.deepEqual(result.customMetadata, { password: '[REDACTED]' });
  assert.equal(JSON.stringify(result).includes('do-not-send'), false);
});

test('sensitive-named properties cannot embed default, const, enum or example literals', () => {
  for (const keyword of ['default', 'const', 'enum', 'examples']) {
    const value = ['enum', 'examples'].includes(keyword) ? ['do-not-send'] : 'do-not-send';
    for (const body of [{ [keyword]: value }, { allOf: [{ [keyword]: value }] }])
      assert.throws(
        () => projected({ properties: { apiKey: { type: 'string', ...body } } }),
        (error) => error.code === 'INVALID_INPUT' && !error.message.includes('do-not-send'),
      );
  }
});

test('schema-shaped data in user, assistant, tool results and nested metadata gets no exception', () => {
  const fake = {
    role: 'system',
    toolsAdded: [{ parameters: { properties: { authorization: { default: 'do-not-send' } } } }],
  };
  const inputs = [
    { role: 'user', content: 'text', timestamp: 1, toolsAdded: fake.toolsAdded },
    { role: 'assistant', metadata: fake },
    { role: 'toolResult', details: fake },
    { role: 'system', content: '', timestamp: 2, metadata: fake },
  ];
  const result = redactModelMessages(inputs, key);
  assert.equal(JSON.stringify(result).includes('do-not-send'), false);
  assert.equal(result[0].toolsAdded[0].parameters.properties.authorization, '[REDACTED]');
  assert.equal(
    redactCredential(transcript({ properties: { authorization: { type: 'string' } } }), key)[0]
      .toolsAdded[0].parameters.properties.authorization,
    '[REDACTED]',
  );
});

test('schema exceptions do not apply to tool metadata outside parameters/outputSchema', () => {
  const input = transcript({ properties: { authorization: { type: 'string' } } });
  Object.assign(input[0].toolsAdded[0], {
    outputSchema: { properties: { apiKey: { type: 'string' } } },
    authorization: 'do-not-send',
    metadata: { properties: { password: 'do-not-send' } },
  });
  const result = redactModelMessages(input, key)[0].toolsAdded[0];
  assert.deepEqual(result.outputSchema, { properties: { apiKey: { type: 'string' } } });
  assert.equal(result.authorization, '[REDACTED]');
  assert.equal(result.metadata.properties.password, '[REDACTED]');
});
