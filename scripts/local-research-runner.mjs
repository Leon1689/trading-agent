/** Development validation only. No deployment provider, profile or personal model key is read. */
import { createHash } from 'node:crypto';
import { TRADING_TASK_NAMES } from '../packages/contracts/src/trading-tasks.ts';
import { isAbsolute } from 'node:path';
import { streamSimple } from '@earendil-works/pi-ai/api/openai-completions';
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript';
import { createNativeSessionRunner } from '../packages/agent-runtime/src/native-session-runtime.ts';
import { createPiSessionHost } from '../packages/trading/pi-session-runtime.js';

export const validationModel = 'Qwen3-4B-Q4_K_M';
export const validationProvider = 'local-llama-validation';
export const validationKeyName = 'ISOLATED_RESEARCH_KEY';
export const modelWindow = 32768;
export function localResearchConfig() {
  return {
    enabled: true,
    provider: validationProvider,
    model: validationModel,
    apiKeyEnv: validationKeyName,
    timeoutMs: 1200000,
    maxToolCalls: 5,
    maxModelCalls: 6,
    maxTokens: 1152,
    maxMessages: 100,
    native: {
      resources: { enabled: false },
      settings: {
        retry: { enabled: false },
        defaultThinkingLevel: 'off',
        compaction: { enabled: true, reserveTokens: 3072, keepRecentTokens: 3000 },
      },
    },
  };
}
export function localModelBase(port) {
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
    throw new Error('Invalid validation port');
  return 'http://127.0.0.1:' + port + '/v1';
}
/** Large JSON Schema repetition bounds can exhaust llama.cpp's grammar compiler.
 * Only the local display moves them to descriptions. The SDK and task still validate the original input. */
export function localCompletionPayload(input) {
  if (!input?.tools?.length) return input;
  // A schema node may be shared across tools. Each tool owns a separate pattern table.
  const payload = { ...input, tools: input.tools.map((tool) => structuredClone(tool)) };
  // The pinned Qwen3 template renders the first system message followed by tool schemas.
  // Keep the schemas in their own empty system envelope for local prefix reuse.
  // The SDK system policy and subsequent user, memory and tool messages remain verbatim.
  if (input.messages?.[0]?.role === 'system') {
    payload.messages = [{ role: 'system', content: '' }, ...input.messages];
  }
  const patterns = new Map();
  function present(schema) {
    if (!schema || typeof schema !== 'object') return;
    if (
      typeof schema.pattern === 'string' &&
      (schema.pattern.length > 22 || !schema.pattern.endsWith('$'))
    ) {
      const source = schema.pattern;
      const name = patterns.get(source) ?? 'R' + (patterns.size + 1);
      patterns.set(source, name);
      schema.description = (schema.description ? schema.description + ' ' : '') + name;
      delete schema.pattern;
    }
    for (const key of ['maxItems', 'maxLength']) {
      const value = schema[key];
      if (Number.isInteger(value) && value > 16) {
        schema.description =
          (schema.description ? schema.description + ' ' : '') +
          'Required ' +
          key +
          ' ' +
          value +
          '.';
        delete schema[key];
      }
    }
    for (const field of ['properties', 'patternProperties', 'definitions', '$defs'])
      Object.values(schema[field] ?? {}).forEach(present);
    for (const field of ['anyOf', 'oneOf', 'allOf', 'prefixItems'])
      (schema[field] ?? []).forEach(present);
    for (const field of ['items', 'additionalProperties', 'propertyNames', 'contains']) {
      const child = schema[field];
      if (Array.isArray(child)) child.forEach(present);
      else present(child);
    }
  }
  for (const tool of payload.tools) {
    patterns.clear();
    present(tool.function?.parameters);
    if (patterns.size) {
      const rules = Array.from(patterns, ([pattern, name]) => name + '=' + pattern);
      tool.function.description =
        (tool.function.description ?? '') +
        '\nRequired field patterns (this tool only): ' +
        rules.join(', ');
    }
  }
  return payload;
}
export function localModelRequest(url, init, port) {
  const address = localModelBase(port) + '/chat/completions';
  if (String(url) !== address || init?.method !== 'POST' || typeof init.body !== 'string')
    throw Error('Only local chat completions are permitted');
  const payload = JSON.parse(init.body);
  if (
    payload.model !== validationModel ||
    payload.stream !== true ||
    !Array.isArray(payload.messages)
  )
    throw Error('Unexpected local model request');
  const tools = (payload.tools ?? []).map((x) => x.function.name);
  if (
    new Set(tools).size !== tools.length ||
    tools.some((name) => !TRADING_TASK_NAMES.includes(name))
  )
    throw Error('Unexpected tool');
  return {
    model: payload.model,
    tools,
    roles: payload.messages.map((m) => m.role),
    messagesSHA256: createHash('sha256').update(JSON.stringify(payload.messages)).digest('hex'),
    bytes: Buffer.byteLength(init.body),
  };
}

/** The pinned Pi chat stream talks only to the temporary process started by the validation command. */
export function createLocalResearchRunner({
  port,
  key,
  sessionDir,
  observe = () => {},
  onSession,
  config = localResearchConfig(),
}) {
  const baseUrl = localModelBase(port);
  if (
    !isAbsolute(sessionDir) ||
    typeof key !== 'string' ||
    !/^[0-9a-f]{64}$/.test(key) ||
    config.provider !== validationProvider ||
    config.model !== validationModel ||
    config.apiKeyEnv !== validationKeyName
  )
    throw Error('Invalid isolated research parameters');
  const host = createPiSessionHost(config, {
    sessionDir,
    env: { [validationKeyName]: key },
    onSession,
  });
  const selectedModel = {
    id: validationModel,
    name: validationModel,
    provider: validationProvider,
    api: 'openai-completions',
    baseUrl,
    reasoning: false,
    input: ['text'],
    contextWindow: modelWindow,
    maxTokens: 4096,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    compat: {
      supportsStore: false,
      supportsDeveloperRole: false,
      supportsMidConvoSystemMessages: true,
      supportsReasoningEffort: false,
      supportsUsageInStreaming: true,
      maxTokensField: 'max_tokens',
      supportsStrictMode: false,
    },
  };
  return createNativeSessionRunner({
    ...host,
    selectedModel,
    streamSimple: (model, context, options) => {
      if (
        model.id !== validationModel ||
        model.provider !== validationProvider ||
        model.baseUrl !== baseUrl
      )
        throw Error('Model identity changed');
      return streamSimple(selectedModel, normalizeContext(context), {
        ...options,
        temperature: 0,
        onPayload: localCompletionPayload,
        cacheRetention: 'none',
        apiKey: key,
        env: {},
        maxRetries: 0,
        fetch: async (url, init) => {
          const info = localModelRequest(url, init, port);
          const startedAt = new Date().toISOString();
          const response = await fetch(baseUrl + '/chat/completions', {
            method: 'POST',
            headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
            body: init.body,
            signal: init.signal,
            redirect: 'error',
          });
          observe({
            ...info,
            status: response.status,
            startedAt,
            headersReceivedAt: new Date().toISOString(),
          });
          return response;
        },
      });
    },
  });
}
