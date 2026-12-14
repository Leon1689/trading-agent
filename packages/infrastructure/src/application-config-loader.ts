import { decodeWireJson } from '../../contracts/src/wire-json.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseApplicationConfigurationLayer } from '../../contracts/src/application-config.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

function layer(value: unknown): {
  [x: string]: unknown;
  pi?: Record<string, unknown> | undefined;
  execution?: Record<string, unknown> | undefined;
} {
  const parsed = parseApplicationConfigurationLayer(value);
  if (!parsed.success)
    throw new TradingError('INVALID_CONFIG', '配置及其中的pi、execution必须是有效JSON对象。');
  return parsed.data;
}

/** Only pi and execution merge one level deep; every other deployment section is replaced. */
export function createApplicationConfigLoader<Configuration>(
  resolve: (input: unknown) => Configuration,
): (home: string, overrides?: unknown) => Configuration {
  return (home, overrides = {}) => {
    let persisted: unknown = {};
    const path = join(home, 'config.json');
    if (existsSync(path)) {
      try {
        persisted = decodeWireJson(readFileSync(path));
      } catch {
        throw new TradingError('INVALID_CONFIG', 'trading agent配置JSON无效。', 500);
      }
    }
    const input = layer(persisted);
    const overlay = layer(overrides);
    return resolve({
      ...input,
      ...overlay,
      pi: { ...input.pi, ...overlay.pi },
      execution: { ...input.execution, ...overlay.execution },
    });
  };
}
