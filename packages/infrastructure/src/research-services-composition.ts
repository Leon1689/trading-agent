import { createAccountServices } from './account-adapters.ts';
import { createResearchService } from './research-adapters.ts';
import { createInvestmentAssistant } from './investment-assistant-adapters.ts';
import { createPortfolioService } from './portfolio-adapters.ts';
import { createReconciliationService } from './reconciliation-adapters.ts';
import { createWatchlistAdapter } from './watchlist-adapters.ts';
import { serviceFailure } from './service-composition-types.ts';
import type { ServiceReadPort } from './service-composition-types.ts';
import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';

type AccountInput = Parameters<typeof createAccountServices>[0];
type ResearchInput = Parameters<typeof createResearchService>[0];
type PortfolioInput = Parameters<typeof createPortfolioService>[0];
export interface ResearchServicesInput {
  store: AccountInput['store'] &
    PortfolioInput['store'] &
    Parameters<typeof createInvestmentAssistant>[0]['store'] &
    Parameters<typeof createReconciliationService>[0]['store'] &
    Parameters<typeof createWatchlistAdapter>[0];
  providers: ServiceReadPort;
  config: Pick<DeploymentConfiguration, 'limits' | 'providers'>;
  readLedger(): unknown;
  technicals: ResearchInput['technicals'];
  calculate: PortfolioInput['calculate'];
  now(): number;
}
export interface ResearchServices {
  accounts: ReturnType<typeof createAccountServices>['accounts'];
  holdingsReports: ReturnType<typeof createAccountServices>['holdingsReports'];
  research: ReturnType<typeof createResearchService>;
  assistant: ReturnType<typeof createInvestmentAssistant>;
  portfolios: ReturnType<typeof createPortfolioService>;
  reconciliation: ReturnType<typeof createReconciliationService>;
  watchlist: ReturnType<typeof createWatchlistAdapter>;
}

/** Assemble read/research services once; each use case receives only its declared ports. */
export function createResearchServices(input: ResearchServicesInput): ResearchServices {
  const { store, providers, config, now } = input;
  const accountServices = createAccountServices({
    store,
    broker: {
      accounts: (signal) => providers.request('broker.accounts', {}, { signal }),
      snapshot: (accountId, signal, correlation) =>
        providers.request(
          'broker.snapshot',
          { accountId },
          { signal, traceId: correlation?.traceId, taskId: correlation?.taskId },
        ),
    },
    allowedAccountIds: () =>
      providers.readAccountIds?.() ?? config.providers.ibkr?.accountIds ?? [],
    listLimit: config.limits.listLimit,
    fail: serviceFailure,
  });
  const accounts = accountServices.accounts;
  const holdingsReports = accountServices.holdingsReports;
  const research = createResearchService({
    market: {
      quote: (symbol, signal, correlation) =>
        providers.request(
          'market.quote',
          { symbol, limit: 5 },
          { signal, traceId: correlation?.traceId, taskId: correlation?.taskId },
        ),
      profile: (symbol, signal, correlation) =>
        providers.request(
          'market.profile',
          { symbol, limit: 5 },
          { signal, traceId: correlation?.traceId, taskId: correlation?.taskId },
        ),
      financials: (symbol, signal, correlation) =>
        providers.request(
          'market.financials',
          { symbol, limit: 5 },
          { signal, traceId: correlation?.traceId, taskId: correlation?.taskId },
        ),
      analysts: (symbol, signal, correlation) =>
        providers.request(
          'market.analysts',
          { symbol, limit: 5 },
          { signal, traceId: correlation?.traceId, taskId: correlation?.taskId },
        ),
      news: (symbol, signal, correlation) =>
        providers.request(
          'market.news',
          { symbol, limit: 5 },
          { signal, traceId: correlation?.traceId, taskId: correlation?.taskId },
        ),
      history: (args, signal) => providers.request('market.history', args, { signal }),
    },
    technicals: input.technicals,
    now,
    createError: serviceFailure,
  });
  const assistant = createInvestmentAssistant({
    store,
    now,
    researchBrief: (args, signal, correlation) => research.brief(args, signal, correlation),
    marketScreen: (args, signal) => providers.request('market.screen', args, { signal }),
    predictionMarkets: (args, signal) => providers.request('predict.markets', args, { signal }),
    fail: serviceFailure,
  });
  const reconciliation = createReconciliationService({
    store,
    now,
    readLedger: input.readLedger,
    listLimit: config.limits.listLimit,
    createError: serviceFailure,
  });
  const portfolios = createPortfolioService({
    store,
    history: (args, signal) => providers.request('market.history', args, { signal }),
    calculate: input.calculate,
    fail: serviceFailure,
    listLimit: config.limits.listLimit,
    historyLimit: config.providers.limits?.maxItems ?? 100,
  });
  const watchlist = createWatchlistAdapter(store);
  return { accounts, holdingsReports, research, assistant, portfolios, reconciliation, watchlist };
}
