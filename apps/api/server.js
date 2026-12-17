import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerWebAssets, startApiServer } from './src/bootstrap.ts';
import { ServerListenSchema } from '../../packages/contracts/src/server-runtime.ts';
import { createApiPorts } from './composition.js';
import { errorBody } from '../../packages/trading/errors.js';
import { createStandaloneRuntime } from '../trading-agent/runtime.js';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '../web/dist');
export const registerAssets = (app, root = webRoot) => registerWebAssets(app, root);

/** Legacy runtime construction only; the typed bootstrap owns all server lifetime work. */
export async function startTradingServer({
  home,
  config,
  port = 3100,
  runtime: suppliedRuntime,
  sessionTtlMs,
  mobile,
} = {}) {
  const listen = ServerListenSchema.parse({ port, sessionTtlMs });
  const runtime = suppliedRuntime ?? (await createStandaloneRuntime({ home, config }));
  let ports;
  try {
    ports = createApiPorts(runtime);
  } catch (error) {
    await runtime.close();
    throw error;
  }
  const settings = runtime.config;
  const server = await startApiServer({
    ports,
    ...listen,
    assetsRoot: webRoot,
    ...(mobile
      ? {
          mobile: {
            remote: mobile,
            root: join(dirname(fileURLToPath(import.meta.url)), '../../dist/private-mobile'),
            model: settings.pi.enabled && settings.pi.provider === 'deepseek',
            ledger: runtime.personalJournal === true || !!settings.providers.ibkr?.paperOnly,
          },
        }
      : {}),
    settings: {
      limits: settings.limits,
      strategyMonitoring: settings.strategyMonitoring,
      scheduler: settings.scheduler,
      orderMonitoring: settings.orderMonitoring,
    },
    host: {
      backgroundTick: (signal) => runtime.service.backgroundTick(signal),
      ...(runtime.ledgerEvents ? { projectLedger: () => runtime.ledgerEvents.flush() } : {}),
      reportFailure: (operation, error) =>
        runtime.service.store.append({ operation, status: 'ERROR', error: errorBody(error) }),
      close: () => runtime.close(),
    },
  });
  return { ...server, runtime };
}
