import { decodeWireJson } from '../contracts/src/wire-json.ts';
/** Shared construction for separately hosted Harness Host/Agent processes. No account configuration is browser-controlled. */
import { existsSync, readFileSync } from 'node:fs';
import { TradingService } from './service.js';
import { resolveConfig } from './config.js';
import { TradingError } from './errors.js';
import { createPiRunner } from './pi-runtime.js';
import { readLedgerEventOrigin } from '../infrastructure/src/ledger-event-origin.ts';

export function loadConfig(path) {
  if (!existsSync(path)) return resolveConfig();
  try {
    return resolveConfig(decodeWireJson(readFileSync(path)));
  } catch (error) {
    throw new TradingError(
      'INVALID_CONFIG',
      'trading-workbench/config.json无效；服务未启动。',
      500,
    );
  }
}
export async function createService(ctx) {
  const config = loadConfig(ctx.dshHomePath('data', 'trading-workbench', 'config.json'));
  const { Ledger } = await import('@local/options-ledger-dashboard/core');
  let originSource;
  const ledger = new Ledger(ctx.dshHomePath('data', 'options-ledger', 'ledger.sqlite'), {
    eventOrigin: () => readLedgerEventOrigin(originSource),
  });
  try {
    const service = new TradingService({
      path: ctx.dshHomePath('data', 'trading-workbench', 'workbench.sqlite'),
      config,
      ledger,
      runner: config.pi.enabled ? createPiRunner(config.pi) : null,
    });
    originSource = service.store;
    return { service, ledger };
  } catch (error) {
    ledger.close();
    throw error;
  }
}
