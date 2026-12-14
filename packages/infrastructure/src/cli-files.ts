import { decodeWireJson } from '../../contracts/src/wire-json.ts';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { z } from 'zod';
import { StandaloneHomeSchema } from '../../contracts/src/standalone-runtime.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

export function resolveCliHome(home: string): string {
  return resolve(StandaloneHomeSchema.parse(home));
}
export function initializeCliHome(home: string, templatePath: string): string {
  const target = resolveCliHome(home);
  const path = join(target, 'config.json');
  if (existsSync(path)) throw new TradingError('CONFIG_EXISTS', '已有配置不覆盖。');
  const template = z.json().parse(decodeWireJson(readFileSync(templatePath)));
  mkdirSync(target, { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(template, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  return path;
}
