import { readFileSync } from 'node:fs';
import { resolveConfig } from '../packages/trading/config.js';
import { decodeWireJson } from '../packages/contracts/src/wire-json.ts';

// Only published examples are opened. Never load a developer's config.json or .env.
export const examples = ['config.example.json', 'config.ibkr-paper.example.json', '.env.example'];

function checkEnvironment(text) {
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim();
    if (!line) continue;
    if (!line.startsWith('#')) return false;
    if (!line.includes('=')) continue;
    const sample = line.slice(1).trim();
    if (sample === 'NODE_EXTRA_CA_CERTS=/absolute/path/to/verified-gateway-ca.pem') continue;
    if (!/^[A-Z][A-Z0-9_]*=$/.test(sample)) return false;
  }
  return true;
}

// A reference to a secret, a credential value, and a public example are different inputs.
// The shipped templates must remain self-contained even when a test machine has provider access.
function inspect(value) {
  if (typeof value === 'string')
    return !/(?:https?:\/\/[^/\s]+@|[?&#](?:token|key|sig)=|\bBearer\s+|-----BEGIN [^\n]*PRIVATE KEY)/i.test(
      value,
    );
  if (!value || typeof value !== 'object') return true;
  return Object.entries(value).every(([key, entry]) => {
    if (
      /(?:credential|password|authorization|(?:api|private|secret|access)[_-]?key|token|secret)(?:env)?$/i.test(
        key,
      ) &&
      entry !== '' &&
      entry !== null
    )
      return false;
    return inspect(entry);
  });
}
export function checkPublicExamples(
  read = (name) => readFileSync(new URL('../' + name, import.meta.url)),
) {
  for (const name of examples) {
    try {
      const bytes = read(name);
      if (name === '.env.example') {
        if (!checkEnvironment(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
          throw Error();
        continue;
      }
      const input = decodeWireJson(bytes);
      if (!inspect(input)) throw Error();
      const config = resolveConfig(input);
      if (
        config.pi.enabled ||
        config.pi.provider ||
        config.pi.model ||
        config.pi.apiKeyEnv ||
        config.scheduler.enabled ||
        input.pi.native.agentDir !== null ||
        Object.keys(input.pi.native.environment).length ||
        input.pi.native.permissions.network.length ||
        input.pi.native.permissions.loopbackListenPorts.length ||
        input.pi.native.permissions.processExecution ||
        input.computer.workspace !== null
      )
        throw Error();
      if (
        Object.keys(input.providers).some((key) => !['mode', 'predict', 'limits'].includes(key)) ||
        input.providers.predict.enabled
      )
        throw Error();
      if (name === 'config.example.json') {
        if (config.execution.mode !== 'READ_ONLY' || config.execution.ibkr !== null) throw Error();
      } else {
        const broker = input.execution.ibkr;
        if (
          config.execution.mode !== 'IBKR_PAPER' ||
          broker.environment !== 'PAPER' ||
          broker.baseUrl !== 'https://localhost:5000/v1/api' ||
          broker.accountIds.length !== 1 ||
          broker.accountIds[0] !== 'DU1234567'
        )
          throw Error();
      }
    } catch {
      throw new Error(
        'Review the offline example and remove credentials, ambiguous fields or active connections in ' +
          name +
          '.',
      );
    }
  }
  return examples.length;
}
