import { createCompatibilityAdapter } from './compatibility-adapter.ts';
import type { CompatibilityAdapterPorts } from './compatibility-adapter.ts';
import { createLegacyFeedback } from './legacy-feedback.ts';
import { catalog, validateInput } from '../../contracts/src/legacy-catalog/catalog.ts';
import {
  LegacyMonitorWatchSchema,
  LegacyMonitorStatusSchema,
} from '../../contracts/src/legacy-monitor.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import type { TradingStore } from './trading-store.ts';
import type { createAccountServices } from './account-adapters.ts';
import type { createInvestmentAssistant } from './investment-assistant-adapters.ts';
import type { createAssistantJobs } from './assistant-job-adapters.ts';
import type { createResearchService } from './research-adapters.ts';
import type { createPortfolioService } from './portfolio-adapters.ts';
import type { createWatchlistAdapter } from './watchlist-adapters.ts';
import type { createPersonalWorkspace } from './personal-workspace-adapters.ts';
import type { createChatTurnService } from './chat-turn-adapters.ts';
import type { createFileService } from './file-adapters.ts';
import type { createWorkspaceFeatures } from './workspace-features-adapters.ts';
import type { createAlertService } from './alert-adapters.ts';
import type { createReconciliationService } from './reconciliation-adapters.ts';
import type { createLocalPaper } from './local-paper-adapters.ts';
import type { createConditionalPaper } from './conditional-paper-adapters.ts';
import type { IbkrPaperGateway } from './ibkr-paper-gateway.ts';
import type { OrderApplication } from '../../application/src/orders.ts';
import type { OrderMonitor } from '../../application/src/order-monitor.ts';

type PersonalWorkspace = ReturnType<typeof createPersonalWorkspace>;
/** Startup-only capability selection. This object is never exposed to a business use case. */
export interface CompatibilityCompositionInput {
  readonly store: Parameters<typeof createLegacyFeedback>[0] &
    Pick<TradingStore, 'events' | 'withOperationCorrelation'>;
  readonly listLimit: number;
  now(): number;
  isClosing(): boolean;
  readonly ledger: CompatibilityAdapterPorts['ledger'];
  readonly news: CompatibilityAdapterPorts['news'];
  readonly market: CompatibilityAdapterPorts['market'];
  readonly accounts: Pick<
    ReturnType<typeof createAccountServices>['accounts'],
    'list' | 'capture' | 'listSnapshots' | 'getSnapshot'
  >;
  readonly holdingsReports: ReturnType<typeof createAccountServices>['holdingsReports'];
  readonly assistant: Pick<
    ReturnType<typeof createInvestmentAssistant>,
    | 'plan'
    | 'getPlan'
    | 'listPlans'
    | 'accept'
    | 'holdings'
    | 'brief'
    | 'opportunities'
    | 'predictionBoard'
  >;
  readonly assistantJobs: Pick<
    ReturnType<typeof createAssistantJobs>,
    'configure' | 'list' | 'run'
  >;
  readonly research: ReturnType<typeof createResearchService>;
  readonly portfolios: Pick<
    ReturnType<typeof createPortfolioService>,
    'save' | 'list' | 'get' | 'backtestLive'
  >;
  readonly watchlist: ReturnType<typeof createWatchlistAdapter>;
  readonly conversations: PersonalWorkspace['conversations'];
  readonly chatTurns: Pick<ReturnType<typeof createChatTurnService>, 'send'>;
  readonly files: ReturnType<typeof createFileService>;
  readonly workspace: Pick<
    ReturnType<typeof createWorkspaceFeatures>,
    | 'searchChats'
    | 'trashChat'
    | 'restoreChat'
    | 'forkChat'
    | 'describeNative'
    | 'exportNative'
    | 'createShare'
    | 'listShares'
    | 'revokeShare'
    | 'createBrief'
    | 'listBriefs'
    | 'updateBrief'
    | 'runBrief'
    | 'getProfile'
    | 'updateProfile'
  >;
  readonly preferences: PersonalWorkspace['preferences'];
  readonly inbox: PersonalWorkspace['inbox'];
  readonly alerts: Pick<
    ReturnType<typeof createAlertService>,
    'create' | 'list' | 'evaluate' | 'update'
  >;
  readonly reconciliation: Pick<
    ReturnType<typeof createReconciliationService>,
    'create' | 'get' | 'list' | 'review'
  >;
  readonly orders: Pick<
    OrderApplication,
    'enabled' | 'upsert' | 'get' | 'list' | 'prepare' | 'refresh'
  >;
  readonly humanOrders: OrderApplication['human'];
  readonly contracts: Pick<IbkrPaperGateway, 'search' | 'options'>;
  readonly orderMonitor: Pick<OrderMonitor, 'watch' | 'status'>;
  readonly paper: Pick<
    ReturnType<typeof createLocalPaper>,
    | 'preview'
    | 'confirm'
    | 'cancel'
    | 'fill'
    | 'replaceDraft'
    | 'createAccount'
    | 'accounts'
    | 'account'
    | 'expireDayOrders'
    | 'orders'
  >;
  readonly conditions: ReturnType<typeof createConditionalPaper>;
}

function contractSymbol(value: unknown): string {
  if (typeof value !== 'string') throw new TradingError('INVALID_SYMBOL', '请提供精确标的代码。');
  return value;
}

/** Preserve the 122-operation boundary for legacy callers; never use this as a model registry. */
export function createCompatibilityComposition(
  dependencies: CompatibilityCompositionInput,
): ReturnType<typeof createCompatibilityAdapter> {
  const {
    accounts,
    holdingsReports,
    assistant,
    assistantJobs,
    research,
    portfolios,
    watchlist,
    conversations,
    chatTurns,
    files,
    workspace,
    preferences,
    inbox,
    alerts,
    reconciliation,
    orders,
    humanOrders,
    contracts,
    orderMonitor,
    paper,
    conditions,
    listLimit,
  } = dependencies;
  const storeForCompatibility = dependencies.store;
  return createCompatibilityAdapter({
    catalog,
    validate: validateInput,
    audit: (event) => storeForCompatibility.append(event),
    run: (correlation, work) => storeForCompatibility.withOperationCorrelation(correlation, work),
    isClosing: dependencies.isClosing,
    ledger: dependencies.ledger,
    news: dependencies.news,
    market: dependencies.market,
    accounts: {
      accounts: {
        list: (_input, context) => accounts.list(context.signal, context),
        capture: (input, context) => accounts.capture(input, context),
        listSnapshots: (input, context) => accounts.listSnapshots(input, context),
        getSnapshot: (input, context) => accounts.getSnapshot(input, context),
      },
      holdings: {
        list: (input, context) => holdingsReports.list(input, context),
        get: (input, context) => holdingsReports.get(input.id, context),
      },
    },
    assistant: {
      plans: {
        draft: (input, context) => assistant.plan(input, context),
        get: (input, context) => assistant.getPlan(input.id, context),
        list: (input, context) => assistant.listPlans(input, context),
        accept: (input) => assistant.accept(input),
      },
      holdings: {
        analyze: (input) => assistant.holdings(input),
        brief: (input, context) => assistant.brief(input, context),
      },
      research: {
        opportunities: (input, context) => assistant.opportunities(input, context),
        predictionBoard: (input, context) => assistant.predictionBoard(input, context),
      },
      jobs: {
        configure: (input) => assistantJobs.configure(input),
        list: () => assistantJobs.list(),
        run: (id, signal) => assistantJobs.run(id, signal, true),
      },
    },
    research: {
      research: {
        compare: (input, signal) => research.compare(input, signal),
        brief: (input, signal) => research.brief(input, signal),
        stock: (input, signal) => research.stock(input, signal),
      },
      portfolios: {
        save: (input) => portfolios.save(input),
        list: (_input, context) => portfolios.list(context),
        get: (input, context) => portfolios.get(input.id, context),
        backtestLive: (input, signal) => portfolios.backtestLive(input, signal),
      },
      watchlist: {
        add: (input, context) => watchlist.add(input, context),
        list: (_input, context) => watchlist.search({ limit: listLimit, offset: 0 }, context).items,
        remove: (input, context) => watchlist.remove(input, context),
      },
    },
    conversations: {
      chats: {
        create: (input) => conversations.create(input),
        list: (input) => conversations.list(input),
        get: (input) => conversations.get(input),
        update: (input) => conversations.update(input),
        recover: (input) => conversations.recover(input),
        feedback: createLegacyFeedback(storeForCompatibility, dependencies.now),
        send: (input, signal) => chatTurns.send(input, signal),
        export: (id) => files.exportChat(id),
      },
      sessions: {
        search: (input) => workspace.searchChats(input),
        trash: (input) => workspace.trashChat(input),
        restore: (input) => workspace.restoreChat(input),
        fork: (input) => workspace.forkChat(input),
        native: (input) => workspace.describeNative(input),
        exportNative: (input) => workspace.exportNative(input),
      },
    },
    workspace: {
      shares: {
        create: (input) => workspace.createShare(input),
        list: () => workspace.listShares(),
        revoke: (input) => workspace.revokeShare(input),
      },
      briefs: {
        create: (input) => workspace.createBrief(input),
        list: () => workspace.listBriefs(),
        update: (input) => workspace.updateBrief(input),
        run: (id, signal, traceId) => workspace.runBrief(id, signal, true, traceId),
      },
      profile: {
        get: () => workspace.getProfile(),
        update: (input) => workspace.updateProfile(input),
      },
      settings: {
        get: () => preferences.get(),
        update: (input) => preferences.update(input),
      },
      audit: {
        list: () => storeForCompatibility.events(listLimit),
      },
    },
    notifications: {
      alerts: {
        create: (input) => alerts.create(input),
        list: () => alerts.list(),
        evaluate: (id, signal) => alerts.evaluate(id, signal),
        update: (input) => alerts.update(input),
      },
      inbox: {
        list: (input, context) => inbox.list(input, context),
        markRead: (input) => inbox.markRead(input),
      },
    },
    files: {
      files: {
        import: (input) => files.import(input),
        list: () => files.list(),
        get: (id) => files.get(id),
        inspectEvents: (id) => files.inspectEvents(id),
        saveReport: (input) => files.saveReport(input),
      },
    },
    reconciliation: {
      reconciliation: {
        create: (input) => reconciliation.create(input),
        get: (id) => reconciliation.get(id),
        list: () => reconciliation.list(),
        review: (input) => reconciliation.review(input),
      },
    },
    execution: {
      trades: {
        upsert: (input, context) => orders.upsert(input, context),
        get: (id) => orders.get(id),
        list: (input) => orders.list(input),
        search: (input, signal) => {
          orders.enabled();
          return contracts.search(contractSymbol(input.symbol), signal);
        },
        options: (input, signal) => {
          orders.enabled();
          return contracts.options(input, signal);
        },
        prepare: (input, signal) => orders.prepare(input, signal),
        confirm: (input, signal) => humanOrders.confirm(input, signal),
        refresh: (input, signal) => orders.refresh(input, signal),
        review: (input) => humanOrders.review(input),
        discard: (input) => humanOrders.discard(input),
      },
      monitor: {
        watch: (input) => orderMonitor.watch(LegacyMonitorWatchSchema.parse(input)),
        status: (input) => {
          const { id } = LegacyMonitorStatusSchema.parse(input);
          return id === undefined ? orderMonitor.status() : orderMonitor.status({ id });
        },
      },
    },
    localExecution: {
      paper: {
        preview: (input) => paper.preview(input),
        confirm: (input) => paper.confirm(input),
        cancel: (input) => paper.cancel(input),
        fill: (input) => paper.fill(input),
        replaceDraft: (input) => paper.replaceDraft(input),
        createAccount: (input) => paper.createAccount(input),
        accounts: () => paper.accounts(),
        account: (id) => paper.account(id),
        orders: (input) => {
          paper.expireDayOrders();
          return paper.orders(input.accountId);
        },
      },
      conditions: {
        create: (input) => conditions.create(input),
        list: (input) => conditions.list(input),
        get: (input) => conditions.get(input),
        cancel: (input) => conditions.cancel(input),
        evaluate: (input) => conditions.evaluate(input),
        previewTriggered: (input) => conditions.previewTriggered(input),
      },
    },
  });
}
