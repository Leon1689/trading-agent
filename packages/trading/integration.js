import { createHttpRequestAudit } from '../infrastructure/src/http-request-audit.ts';
/** Optional authenticated legacy transport. The standalone app uses Hono named routes. */
import { createService } from './runtime.js';
import { locales } from './locales.js';
import { errorBody } from './errors.js';
import {
  createCompatibilityHttpHandler,
  mountCompatibilityHttp,
} from '../infrastructure/src/compatibility-http.ts';
export const name = 'trading-workbench';
export const inject = ['connection', 'dshHomePath'];
function httpPorts(service) {
  return {
    requestBytes: service.config.limits.requestBytes,
    requestAudit: createHttpRequestAudit(service.store),
    bootstrap: () => service.bootstrap(),
    locales,
    execute: (operation, args, context) => service.execute(operation, args, context),
    failure: errorBody,
  };
}
export const createHttpHandler = (service) => createCompatibilityHttpHandler(httpPorts(service));
export async function apply(ctx) {
  const { service, ledger } = await createService(ctx);
  return mountCompatibilityHttp(ctx, {
    ...httpPorts(service),
    scheduler: service.config.scheduler,
    tick: (signal) => service.tick(signal),
    report: (error) =>
      service.store.append({
        operation: 'scheduler.tick',
        status: 'ERROR',
        error: errorBody(error),
      }),
    closeService: () => service.close(),
    closeLedger: () => ledger.close(),
  });
}
