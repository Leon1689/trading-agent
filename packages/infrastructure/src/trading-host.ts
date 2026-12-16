import type { Preferences, PublicConversation } from '../../domain/src/personal-workspace.ts';
import { createResearchServices } from './research-services-composition.ts';
import type { ResearchServices } from './research-services-composition.ts';
import { createWorkspaceServices } from './workspace-services-composition.ts';
import type {
  WorkspaceServices,
  WorkspaceServicesInput,
} from './workspace-services-composition.ts';
import { createConversationServices } from './conversation-services-composition.ts';
import type {
  ConversationServices,
  ConversationServicesInput,
} from './conversation-services-composition.ts';
import { createCompatibilityComposition } from './compatibility-composition.ts';
import { createEventRepository } from './event-repository.ts';
import { TradingStore } from './trading-store.ts';
import { createProviders } from './read-providers.ts';
import { hasManualPush } from './pushover.ts';
import { createBrokerReadConnectionAdapter } from './broker-read-connection-adapter.ts';
import type { BrokerReadConnectionAdapter } from './broker-read-connection-adapter.ts';
import type { ServiceReadPort } from './service-composition-types.ts';
import { createTaskHost } from './task-host-composition.ts';
import type { TaskHostRuntime } from './task-host-composition.ts';
import type {
  TaskToolBindings,
  TaskToolDefinition,
  TaskToolOptions,
} from '../../contracts/src/task-tool.ts';
import { PaperExecution, createConditionalHost } from './simulation-host.ts';
import type { createConditionalPaper } from './conditional-paper-adapters.ts';
import { TradeFlow } from './order-host.ts';
import { classifyNews } from './news-classification.ts';
import { BackgroundWorkService } from '../../application/src/background-work.ts';
import { technicalIndicators } from '../../application/src/research-analysis.ts';
import { backtestPortfolio } from '../../application/src/portfolio-analysis.ts';
import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';
import { catalog } from '../../contracts/src/legacy-catalog/catalog.ts';
import { NativeTurnScopeSchema } from '../../contracts/src/native-turn.ts';
import { ReadProviderOperationSchema } from '../../contracts/src/provider-operations.ts';
import { assertTrading as requireThat } from '../../domain/src/trading-error.ts';
import { chatScopes } from '../../domain/src/chat-turn.ts';
import type { ModelTurnInput } from '../../domain/src/chat-turn.ts';

export interface TradingHostLedger {
  read(): unknown;
  view(): unknown;
  change(input: unknown, signal?: AbortSignal): unknown;
}
export interface TradingHostProviders extends ServiceReadPort {
  capabilities(): unknown;
}
export interface TradingHostRunner {
  (
    input: Omit<ModelTurnInput, 'assertCurrent'> & { tools: TaskToolDefinition[] },
  ): Promise<unknown>;
  supportsImages?: boolean;
  native?: unknown;
  computer?: unknown;
  fork?: WorkspaceServicesInput['sessions']['fork'];
  describe?: WorkspaceServicesInput['sessions']['describe'];
  export?: WorkspaceServicesInput['sessions']['export'];
}
export type TradingHostOrders = TradeFlow;
export type HostToolOptions = TaskToolOptions;
export type TradingHostTasks = TaskHostRuntime;
type LocalPaper = PaperExecution;
/** Only host construction receives schema, registry and public-error adapters. */
export interface TradingHostBindings {
  resolveConfig(input: unknown): DeploymentConfiguration;
  tools: TaskToolBindings;
  failure: ConversationServicesInput['failure'];
}
export interface TradingHostInput {
  path?: string;
  config?: unknown;
  ledger?: TradingHostLedger | null;
  providers?: TradingHostProviders;
  runner?: TradingHostRunner | null;
  gateway?: TradingHostOrders['gateway'];
  store?: TradingStore;
  now?: () => number;
}

/** Typed host assembly; the compatibility constructor supplies only named configuration, tool and error adapters. */
export function createTradingHostClass(
  bindings: TradingHostBindings,
): new (input: TradingHostInput) => TradingHost {
  const allScopes: readonly string[] = chatScopes.filter((scope) => scope !== 'researchWrite');
  const errorBody = bindings.failure;
  return class TradingService {
    config: DeploymentConfiguration;
    ledger: TradingHostLedger | null;
    providers: TradingHostProviders;
    brokerReadConnection: BrokerReadConnectionAdapter;
    store: TradingStore;
    runner: TradingHostRunner | null;
    now: () => number;
    activeChats: Set<string>;
    activeAlerts: Set<string>;
    closing: boolean;
    closePromise: Promise<void> | undefined;
    businessEvents: ReturnType<typeof createEventRepository>;
    trades: TradingHostOrders;
    paper: LocalPaper;
    conditions: ReturnType<typeof createConditionalPaper>;
    accounts: ResearchServices['accounts'];
    holdingsReports: ResearchServices['holdingsReports'];
    research: ResearchServices['research'];
    assistant: ResearchServices['assistant'];
    portfolios: ResearchServices['portfolios'];
    reconciliation: ResearchServices['reconciliation'];
    watchlist: ResearchServices['watchlist'];
    workspace: WorkspaceServices['workspace'];
    assistantJobs: WorkspaceServices['assistantJobs'];
    files: WorkspaceServices['files'];
    alerts: WorkspaceServices['alerts'];
    orderMonitor: WorkspaceServices['orderMonitor'];
    conversations: ConversationServices['conversations'];
    inbox: ConversationServices['inbox'];
    preferences: ConversationServices['preferences'];
    researchMemory: ConversationServices['researchMemory'];
    chatTurns: ConversationServices['chatTurns'];
    chatJobs: ConversationServices['chatJobs'];
    background: BackgroundWorkService;
    compatibility: ReturnType<typeof createCompatibilityComposition>;
    private _taskRuntime: TradingHostTasks | undefined;

    constructor({
      path,
      config = {},
      ledger = null,
      providers,
      runner = null,
      gateway,
      store,
      now = () => Date.now(),
    }: TradingHostInput) {
      this.config = bindings.resolveConfig(config);
      this.ledger = ledger;
      this.providers = providers ?? createProviders(this.config.providers);
      requireThat(
        store || typeof path === 'string',
        'STORE_REQUIRED',
        '需要明确业务数据库路径或已打开的仓储。',
      );
      this.store = store ?? new TradingStore(path ?? '');
      this.runner = runner;
      this.now = now;
      this.activeChats = new Set();
      this.activeAlerts = new Set();
      this.closing = false;
      try {
        this.brokerReadConnection = createBrokerReadConnectionAdapter({
          store: this.store,
          raw: this.providers,
          settings: this.config.providers,
          now,
        });
        this.providers = this.brokerReadConnection.providers;
        this.businessEvents = createEventRepository({ database: this.store.db, now });
        this.trades = new TradeFlow(this.store, this.config, {
          guardBrokerRead: this.brokerReadConnection.guardBrokerRead,
          gateway,
          now,
          readAccounts: () =>
            this.providers.readAccountIds?.() ?? this.config.providers.ibkr?.accountIds ?? [],
        });
        this.paper = new PaperExecution(this.store, this.config, now);
        this.conditions = createConditionalHost(this.store, this.paper, now);
        const researchServices = createResearchServices({
          store: this.store,
          config: this.config,
          providers: this.providers,
          now,
          technicals: technicalIndicators,
          calculate: backtestPortfolio,
          readLedger: () => {
            requireThat(this.ledger, 'LEDGER_UNAVAILABLE', '期权账本尚未配置。', 503);
            return this.ledger.read();
          },
        });
        this.accounts = researchServices.accounts;
        this.holdingsReports = researchServices.holdingsReports;
        this.research = researchServices.research;
        this.assistant = researchServices.assistant;
        this.portfolios = researchServices.portfolios;
        this.reconciliation = researchServices.reconciliation;
        this.watchlist = researchServices.watchlist;

        const workspaceServices = createWorkspaceServices({
          store: this.store,
          config: this.config,
          providers: this.providers,
          now,
          activeAlerts: this.activeAlerts,
          failure: errorBody,
          sessions: {
            fork: this.runner?.fork?.bind(this.runner),
            describe: this.runner?.describe?.bind(this.runner),
            export: this.runner?.export?.bind(this.runner),
          },
          researchBrief: (args, signal, correlation) =>
            this.research.brief(args, signal, correlation),
          readSnapshot: (accountId, signal, diagnostics) =>
            this.accounts.read(
              { accountId },
              { signal, traceId: diagnostics?.traceId, taskId: diagnostics?.taskId },
            ),
          conditions: {
            get: (id) => this.conditions.get(id),
            evaluate: (args) => this.conditions.evaluate(args),
          },
          holdings: {
            analyzeSnapshot: (snapshot) => this.assistant.analyzeSnapshot(snapshot),
            researchHoldings: (analysis, context) =>
              this.assistant.researchHoldings(analysis, context),
          },
          orders: {
            require: (id) => this.store.require('tradeIntent', id),
            ensureEnabled: () => this.trades.enabled(),
            refresh: (id, signal, guard, diagnostics) =>
              this.trades.refresh({ id }, signal, guard, {
                traceId: diagnostics?.traceId,
                taskId: diagnostics?.taskId,
              }),
          },
        });
        this.workspace = workspaceServices.workspace;
        this.assistantJobs = workspaceServices.assistantJobs;
        this.files = workspaceServices.files;
        this.alerts = workspaceServices.alerts;
        this.orderMonitor = workspaceServices.orderMonitor;

        const conversationServices = createConversationServices({
          store: this.store,
          database: this.store.db,
          events: this.businessEvents,
          config: this.config,
          activeChats: this.activeChats,
          now,
          enabled: Boolean(this.runner && this.config.pi.enabled),
          supportsImages: this.runner?.supportsImages === true,
          run: ({ assertCurrent, ...args }) => {
            requireThat(this.runner, 'MODEL_DISABLED', '模型尚未配置。', 503);
            return this.runner({
              ...args,
              tools: this.modelTools(args.scopes, args.signal, assertCurrent, {
                traceId: args.traceId,
                chatId: args.chatId,
                sourceMessage: args.message,
                ...(args.strategyDialogue?.previous
                  ? { previousStrategyQuestion: args.strategyDialogue.previous }
                  : {}),
                ...(args.selectedAccountId ? { selectedAccountId: args.selectedAccountId } : {}),
              }),
            });
          },
          importAttachment: (input) => this.files.import(input),
          failure: errorBody,
        });
        this.conversations = conversationServices.conversations;
        this.inbox = conversationServices.inbox;
        this.preferences = conversationServices.preferences;
        this.researchMemory = conversationServices.researchMemory;
        this.chatTurns = conversationServices.chatTurns;
        this.chatJobs = conversationServices.chatJobs;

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
          trades,
          orderMonitor,
          paper,
          conditions,
        } = this;
        const storeForCompatibility = this.store;
        const listLimit = this.config.limits.listLimit;
        this.background = new BackgroundWorkService(
          {
            now: this.now,
            expireLocalDayOrders: () => paper.expireDayOrders(),
            alerts: { tick: (signal) => alerts.tick(signal) },
            briefs: {
              due: (now, limit) => storeForCompatibility.dueRecords('brief', now, limit),
              run: (id, signal) => workspace.runBrief(id, signal, false),
            },
            assistantJobs: { tick: (signal) => assistantJobs.tick(signal) },
            orderMonitor: { tick: (signal) => orderMonitor.tick(signal) },
            strategies: {
              tick: (signal) => {
                const controls = this.taskRuntime.strategyControls;
                requireThat(controls, 'CAPABILITY_UNAVAILABLE', '策略监控尚未配置。', 503);
                return controls.system.tick({ allowedScopes: allScopes, signal });
              },
            },
            allocations: {
              tick: async (signal) =>
                this.taskRuntime.strategyAllocation?.system.tick({
                  allowedScopes: allScopes,
                  signal,
                }) ?? [],
            },
            failure: errorBody,
          },
          {
            schedulerEnabled: this.config.scheduler.enabled,
            strategyMonitoringEnabled: this.config.strategyMonitoring.enabled,
            listLimit,
          },
        );
        this.compatibility = createCompatibilityComposition({
          store: storeForCompatibility,
          listLimit,
          now: this.now,
          isClosing: () => this.closing,
          ledger: this.ledger
            ? {
                view: () => {
                  requireThat(this.ledger, 'LEDGER_UNAVAILABLE', '期权账本尚未配置。', 503);
                  return this.ledger.view();
                },
                change: (input, signal) => {
                  requireThat(this.ledger, 'LEDGER_UNAVAILABLE', '期权账本尚未配置。', 503);
                  return this.ledger.change(input, signal);
                },
              }
            : null,
          news: classifyNews,
          market: {
            request: (operation, input, options) => {
              const name = ReadProviderOperationSchema.safeParse(operation);
              requireThat(
                name.success,
                'UNSUPPORTED',
                'Operation is not in the read-only provider allowlist',
                501,
              );
              return this.providers.request(name.data, input, options);
            },
          },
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
          orders: trades.application,
          humanOrders: trades.application.human,
          contracts: {
            search: (symbol, signal) => trades.gateway.search(symbol, signal),
            options: (input, signal) => trades.gateway.options(input, signal),
          },
          orderMonitor,
          paper,
          conditions,
        });
      } catch (error) {
        // Injected stores remain the caller's responsibility until construction succeeds.
        if (!store) {
          try {
            this.store.close();
          } catch (cleanupError) {
            throw new AggregateError(
              [error, cleanupError],
              'Trading service startup and cleanup failed.',
              { cause: error },
            );
          }
        }
        throw error;
      }
    }
    capabilities(): TradingCapabilities {
      return {
        native: this.runner?.native ?? null,
        computer: this.runner?.computer ?? null,
        providers: this.providers.capabilities(),
        brokerAccess:
          this.config.execution.mode === 'IBKR_PAPER' ? 'PAPER_HUMAN_CONFIRM' : 'READ_ONLY',
        reconciliation: { savedReports: true, automaticLedgerPosting: false },
        orderMonitoring: {
          enabled: this.config.orderMonitoring.enabled,
          perOrderOptIn: true,
          intervalMs: this.config.orderMonitoring.intervalMs,
        },
        conversationalTrading: {
          intent: true,
          humanConfirmation: true,
          brokerPaper: this.config.execution.mode === 'IBKR_PAPER',
          connectionValidated: false,
          live: false,
        },
        execution: this.config.execution.mode,
        chat: {
          enabled: this.config.pi.enabled && !!this.runner,
          images: this.config.pi.enabled && this.runner?.supportsImages === true,
          ...(this.config.pi.enabled &&
          this.config.pi.provider === 'deepseek' &&
          this.config.pi.model === 'deepseek-flash'
            ? { model: 'deepseek-flash' as const }
            : {}),
        },
        notifications: {
          local: true,
          background: this.config.scheduler.enabled,
          externalDelivery: hasManualPush(this.config.notificationDelivery),
        },
        files: [
          'text/csv',
          'application/json',
          'application/x-ndjson',
          'text/plain',
          'text/markdown',
          'image/png',
          'image/jpeg',
          'image/webp',
          'image/gif',
        ],
        liveTrading: false,
        publicSharing: false,
        nativeMobileApp: false,
        installableWebApp: true,
        localSharing: true,
        conditionalPreviews: true,
        personalAssistant: {
          investmentPlans: true,
          holdingsBriefs: true,
          optionStrategies: true,
          predictionDepth: true,
          conditionMonitoring: true,
          automaticBrokerSubmission: false,
        },
      };
    }
    bootstrap(): TradingBootstrap {
      return {
        catalog,
        capabilities: this.capabilities(),
        settings: this.settings(),
        limits: {
          textFileBytes: this.config.limits.textFileBytes,
          imageBytes: this.config.limits.imageBytes,
          requestBytes: this.config.limits.requestBytes,
          requestTimeoutMs: this.config.pi.timeoutMs + 10000,
        },
      };
    }
    settings(): Preferences {
      return this.preferences.get();
    }
    /** Legacy transport only. Main Hono and task handlers call named application services. */
    execute(
      operation: string,
      args: unknown = {},
      context: Parameters<ReturnType<typeof createCompatibilityComposition>['execute']>[2] = {},
    ): Promise<unknown> {
      return this.compatibility.execute(operation, args, context);
    }
    async evaluateAlert(id: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
      return this.alerts.evaluate(id, signal);
    }
    backgroundTick(signal?: AbortSignal): Promise<unknown[]> {
      return this.background.backgroundTick(signal);
    }
    tick(signal?: AbortSignal): Promise<unknown[]> {
      return this.background.tick(signal);
    }
    readShare(token: string): Record<string, unknown> {
      return this.workspace.readShare(token);
    }
    get taskRuntime(): TradingHostTasks {
      this._taskRuntime ??= createTaskHost(
        {
          accounts: this.accounts,
          strategyMonitoring: this.config.strategyMonitoring,
          allocationSchedulingEnabled: () => this.config.scheduler.enabled,
          providers: this.providers,
          store: this.store,
          ledger: this.ledger ?? undefined,
          trades: this.trades,
          limits: this.config.limits,
          now: this.now,
        },
        bindings.tools,
      );
      return this._taskRuntime;
    }
    modelTools(
      scopes: unknown,
      signal?: AbortSignal,
      runGuard?: () => void,
      binding: NonNullable<HostToolOptions['binding']> = {},
    ): TaskToolDefinition[] {
      const parsed = NativeTurnScopeSchema.array().safeParse(scopes);
      requireThat(parsed.success, 'INVALID_SCOPES', '数据访问范围无效。');
      return this.taskRuntime.modelTools({
        allowedScopes: parsed.data,
        signal,
        binding,
        runGuard: () => {
          requireThat(!this.closing, 'CLOSING', '服务正在关闭。', 503);
          runGuard?.();
        },
      });
    }
    async sendChat(args: unknown, signal?: AbortSignal): Promise<PublicConversation> {
      return this.chatTurns.send(args, signal);
    }
    close(): Promise<void> | void {
      if (this.closing) return this.closePromise;
      this.closing = true;
      this.brokerReadConnection.close();
      const drained = this.chatJobs.close();
      if (drained) {
        this.closePromise = drained.finally(() => this.store.close());
        return this.closePromise;
      }
      this.store.close();
    }
  };
}

export type TradingCapabilities = {
  native: NonNullable<TradingHostRunner['native']> | null;
  computer: NonNullable<TradingHostRunner['computer']> | null;
  providers: unknown;
  brokerAccess: string;
  reconciliation: { savedReports: boolean; automaticLedgerPosting: boolean };
  orderMonitoring: { enabled: boolean; perOrderOptIn: boolean; intervalMs: number };
  conversationalTrading: {
    intent: boolean;
    humanConfirmation: boolean;
    brokerPaper: boolean;
    connectionValidated: boolean;
    live: boolean;
  };
  execution: 'READ_ONLY' | 'LOCAL_PAPER' | 'IBKR_PAPER';
  chat: { enabled: boolean; images: boolean; model?: 'deepseek-flash' };
  notifications: { local: boolean; background: boolean; externalDelivery: boolean };
  files: string[];
  liveTrading: boolean;
  publicSharing: boolean;
  nativeMobileApp: boolean;
  installableWebApp: boolean;
  localSharing: boolean;
  conditionalPreviews: boolean;
  personalAssistant: {
    investmentPlans: boolean;
    holdingsBriefs: boolean;
    optionStrategies: boolean;
    predictionDepth: boolean;
    conditionMonitoring: boolean;
    automaticBrokerSubmission: boolean;
  };
};
export interface TradingBootstrap {
  catalog: typeof catalog;
  capabilities: TradingCapabilities;
  settings: Preferences;
  limits: {
    textFileBytes: number;
    imageBytes: number;
    requestBytes: number;
    requestTimeoutMs: number;
  };
}

/** Public host surface for the composition root; business modules still receive narrow ports. */
export interface TradingHost {
  config: DeploymentConfiguration;
  ledger: TradingHostLedger | null;
  providers: TradingHostProviders;
  brokerReadConnection: BrokerReadConnectionAdapter;
  store: TradingStore;
  runner: TradingHostRunner | null;
  now: () => number;
  activeChats: Set<string>;
  activeAlerts: Set<string>;
  closing: boolean;
  closePromise: Promise<void> | undefined;
  businessEvents: ReturnType<typeof createEventRepository>;
  trades: TradingHostOrders;
  paper: LocalPaper;
  conditions: ReturnType<typeof createConditionalPaper>;
  accounts: ResearchServices['accounts'];
  holdingsReports: ResearchServices['holdingsReports'];
  research: ResearchServices['research'];
  assistant: ResearchServices['assistant'];
  portfolios: ResearchServices['portfolios'];
  reconciliation: ResearchServices['reconciliation'];
  watchlist: ResearchServices['watchlist'];
  workspace: WorkspaceServices['workspace'];
  assistantJobs: WorkspaceServices['assistantJobs'];
  files: WorkspaceServices['files'];
  alerts: WorkspaceServices['alerts'];
  orderMonitor: WorkspaceServices['orderMonitor'];
  conversations: ConversationServices['conversations'];
  inbox: ConversationServices['inbox'];
  preferences: ConversationServices['preferences'];
  researchMemory: ConversationServices['researchMemory'];
  chatTurns: ConversationServices['chatTurns'];
  chatJobs: ConversationServices['chatJobs'];
  background: BackgroundWorkService;
  compatibility: ReturnType<typeof createCompatibilityComposition>;
  capabilities(): TradingCapabilities;
  bootstrap(): TradingBootstrap;
  settings(): Preferences;
  execute(
    operation: string,
    args?: unknown,
    context?: Parameters<ReturnType<typeof createCompatibilityComposition>['execute']>[2],
  ): Promise<unknown>;
  evaluateAlert(id: string, signal?: AbortSignal): Promise<Record<string, unknown>>;
  backgroundTick(signal?: AbortSignal): Promise<unknown[]>;
  tick(signal?: AbortSignal): Promise<unknown[]>;
  readShare(token: string): Record<string, unknown>;
  readonly taskRuntime: TradingHostTasks;
  modelTools(
    scopes: unknown,
    signal?: AbortSignal,
    runGuard?: () => void,
    binding?: NonNullable<HostToolOptions['binding']>,
  ): TaskToolDefinition[];
  sendChat(args: unknown, signal?: AbortSignal): Promise<PublicConversation>;
  close(): Promise<void> | void;
}
