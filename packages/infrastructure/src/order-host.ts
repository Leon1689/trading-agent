import type { LegacyOrderStatus } from '../../domain/src/order-state.ts';
import { createOrderApplication } from './order-adapters.ts';
import type { LegacyOrderGateway, OrderStoreBoundary } from './order-adapters.ts';
import { IbkrPaperGateway } from './ibkr-paper-gateway.ts';
import { serviceFailure } from './service-composition-types.ts';
import { legacyOrderStatus } from '../../domain/src/order-state.ts';
import { analyzeWheel } from '../../application/src/wheel-analysis.ts';
import type { OrderApplication } from '../../application/src/orders.ts';
import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';

export type OrderHostGateway = LegacyOrderGateway & Pick<IbkrPaperGateway, 'search' | 'options'>;
/** Retains the historical facade; all order transitions and human actions stay in OrderApplication. */
export class TradeFlow {
  store: OrderStoreBoundary;
  config: DeploymentConfiguration;
  now: () => number;
  gateway: OrderHostGateway;
  application: OrderApplication;
  constructor(
    store: OrderStoreBoundary,
    config: DeploymentConfiguration,
    {
      gateway,
      now = Date.now,
      readAccounts,
      guardBrokerRead,
    }: {
      gateway?: OrderHostGateway;
      now?: () => number;
      readAccounts?: () => readonly string[];
      guardBrokerRead?: <T>(
        signal: AbortSignal,
        work: (active: AbortSignal) => Promise<T>,
      ) => Promise<T>;
    } = {},
  ) {
    this.store = store;
    this.config = config;
    this.now = now;
    this.gateway = gateway ?? new IbkrPaperGateway(config.execution.ibkr);
    this.application = createOrderApplication({
      store,
      config,
      gateway: this.gateway,
      guardBrokerRead,
      readAccounts: readAccounts ?? (() => config.providers?.ibkr?.accountIds ?? []),
      fixtureSnapshot:
        config.providers?.mode === 'synthetic' &&
        gateway !== undefined &&
        !(gateway instanceof IbkrPaperGateway),
      requireAccountSnapshot: config.providers?.mode === 'live' && Boolean(config.providers?.ibkr),
      now,
      analyzeWheel,
      createError: serviceFailure,
    });
  }
  enabled(
    ...args: Parameters<OrderApplication['enabled']>
  ): ReturnType<OrderApplication['enabled']> {
    return this.application.enabled(...args);
  }
  fields(...args: Parameters<OrderApplication['fields']>): ReturnType<OrderApplication['fields']> {
    return this.application.fields(...args);
  }
  completeness(
    ...args: Parameters<OrderApplication['completeness']>
  ): ReturnType<OrderApplication['completeness']> {
    return this.application.completeness(...args);
  }
  get(...args: Parameters<OrderApplication['get']>): ReturnType<OrderApplication['get']> {
    return this.application.get(...args);
  }
  list(...args: Parameters<OrderApplication['list']>): ReturnType<OrderApplication['list']> {
    return this.application.list(...args);
  }
  previewEdit(
    ...args: Parameters<OrderApplication['previewEdit']>
  ): ReturnType<OrderApplication['previewEdit']> {
    return this.application.previewEdit(...args);
  }
  upsert(...args: Parameters<OrderApplication['upsert']>): ReturnType<OrderApplication['upsert']> {
    return this.application.upsert(...args);
  }
  prepare(
    ...args: Parameters<OrderApplication['prepare']>
  ): ReturnType<OrderApplication['prepare']> {
    return this.application.prepare(...args);
  }
  activeContract(
    ...args: Parameters<OrderApplication['activeContract']>
  ): ReturnType<OrderApplication['activeContract']> {
    return this.application.activeContract(...args);
  }
  fresh(...args: Parameters<OrderApplication['fresh']>): ReturnType<OrderApplication['fresh']> {
    return this.application.fresh(...args);
  }
  wheel(...args: Parameters<OrderApplication['wheel']>): ReturnType<OrderApplication['wheel']> {
    return this.application.wheel(...args);
  }
  review(
    ...args: Parameters<OrderApplication['human']['review']>
  ): ReturnType<OrderApplication['human']['review']> {
    return this.application.human.review(...args);
  }
  confirm(
    ...args: Parameters<OrderApplication['human']['confirm']>
  ): ReturnType<OrderApplication['human']['confirm']> {
    return this.application.human.confirm(...args);
  }
  refresh(
    ...args: Parameters<OrderApplication['refresh']>
  ): ReturnType<OrderApplication['refresh']> {
    return this.application.refresh(...args);
  }
  discard(
    ...args: Parameters<OrderApplication['human']['discard']>
  ): ReturnType<OrderApplication['human']['discard']> {
    return this.application.human.discard(...args);
  }
  classify(...args: Parameters<OrderApplication['classify']>): { status: LegacyOrderStatus } {
    const result = this.application.classify(...args);
    return { status: legacyOrderStatus(result.state), ...result.changes };
  }
}
