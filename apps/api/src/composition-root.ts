import { bindStockCostPorts, journalAccounts } from './stock-cost-ports.ts';
import { reviewMonitorSession } from '../../../packages/application/src/strategy-session.ts';
import { paperActivityAdapter } from '../../../packages/infrastructure/src/ibkr-history-adapter.ts';
import { createOrderStudyAdapter } from '../../../packages/infrastructure/src/order-study-adapter.ts';
import { createAllocationFunding } from '../../../packages/infrastructure/src/allocation-funding-adapter.ts';
import { createLocalStrategyAdapter } from '../../../packages/infrastructure/src/strategy-local-history-adapter.ts';
import { createPersonalRecordAdapter } from '../../../packages/infrastructure/src/personal-record-adapter.ts';
import { createLongOptionAdapter } from '../../../packages/infrastructure/src/long-options-adapter.ts';
import { createLedgerOptionOpenAdapter } from '../../../packages/infrastructure/src/ledger-option-open-adapter.ts';
import { createLedgerOptionCloseAdapter } from '../../../packages/infrastructure/src/ledger-option-close-adapter.ts';
import { createConditionalWorkspaceAdapter } from '../../../packages/infrastructure/src/conditional-workspace-adapter.ts';
import type { ConditionalPaperAdapter } from '../../../packages/infrastructure/src/conditional-paper-adapters.ts';
import {
  accountPolicy,
  readAccountActivity,
} from '../../../packages/application/src/account-activity.ts';
import { brokerConnections } from '../../../packages/application/src/broker-connections.ts';
import { createWheelRollAdapter } from '../../../packages/infrastructure/src/wheel-roll-adapter.ts';
import { createHttpRequestAudit } from '../../../packages/infrastructure/src/http-request-audit.ts';
import type { HttpAuditStore } from '../../../packages/infrastructure/src/http-request-audit.ts';
import { createLedgerDeliveryAdapter } from '../../../packages/infrastructure/src/ledger-delivery-adapter.ts';
import type { BrokerReadConnectionService } from '../../../packages/application/src/broker-read-connection.ts';
import { integrationCapabilities } from '../../../packages/application/src/integration-capabilities.ts';
import { createPersonalDataAdapter } from '../../../packages/infrastructure/src/personal-data-adapter.ts';
import { ReadProviderOperationSchema } from '../../../packages/contracts/src/provider-operations.ts';
import { bindLedgerCorrectionPorts } from './ledger-correction-ports.ts';
import { bindOpeningCoveragePorts } from './ledger-opening-ports.ts';
import type { OptionsLedger } from '../../../packages/application/src/options-ledger.ts';
import { z } from 'zod';
import { createResearchFollowAdapter } from '../../../packages/infrastructure/src/research-follow-adapter.ts';
import { StrategyVersionSchema } from '../../../packages/contracts/src/trading-library.ts';
import { AllocationReadSchema } from '../../../packages/contracts/src/strategy-allocation.ts';
import type { ProtectionSource } from '../../../packages/infrastructure/src/execution-protection-adapter.ts';
import { createExecutionBudgets } from '../../../packages/infrastructure/src/execution-budget-adapters.ts';
import { createConversationStrategies } from '../../../packages/application/src/conversation-strategies.ts';
import { SqliteTradingLibraryRepository } from '../../../packages/infrastructure/src/trading-library-adapters.ts';
import { readPdfText } from '../../../packages/permissions/src/pdf-text-reader.ts';
import { createStrategyArenaAdapter } from '../../../packages/infrastructure/src/strategy-arena-adapters.ts';
import { createApplePush } from '../../../packages/infrastructure/src/phone-push.ts';
import { createNotificationPushAdapter } from '../../../packages/infrastructure/src/notification-push.ts';
import { createNotificationRetentionAdapter } from '../../../packages/infrastructure/src/notification-retention-adapters.ts';
import { compareStatements } from '../../../packages/application/src/statement-comparison.ts';
import { personalCapabilities } from '../../../packages/application/src/personal-capabilities.ts';
import { createChatFeedbackAdapter } from '../../../packages/infrastructure/src/chat-feedback-adapters.ts';
import { createWorkspaceSearchAdapter } from '../../../packages/infrastructure/src/workspace-search-adapters.ts';
import { createSharePreviewAdapter } from '../../../packages/infrastructure/src/share-preview-adapters.ts';
import { createLedgerBindingAdapter } from '../../../packages/infrastructure/src/ledger-binding-adapters.ts';
import { BrokerProbeFailure } from '../../../packages/domain/src/broker-probe.ts';
import { TradingError } from '../../../packages/domain/src/trading-error.ts';

import { TaskLedgerViewSchema } from '../../../packages/contracts/src/task-runtime.ts';
import type { DeploymentConfiguration } from '../../../packages/contracts/src/deployment-config.ts';
import { requireChatHistory } from './routes/chat-context.ts';
import type { TradingApiPorts, HumanRequestContext } from './ports.ts';
import { reportAccountId } from '../../../packages/domain/src/accounts.ts';
import type { createAccountServices } from '../../../packages/infrastructure/src/account-adapters.ts';
import type { createPersonalWorkspace } from '../../../packages/infrastructure/src/personal-workspace-adapters.ts';
import type { createWorkspaceFeatures } from '../../../packages/infrastructure/src/workspace-features-adapters.ts';
import type { createChatTurnService } from '../../../packages/infrastructure/src/chat-turn-adapters.ts';
import type { createChatJobs } from '../../../packages/infrastructure/src/chat-job-adapters.ts';
import type { createResearchMemoryAdapter } from '../../../packages/infrastructure/src/research-memory-adapters.ts';
import type { createWatchlistAdapter } from '../../../packages/infrastructure/src/watchlist-adapters.ts';
import type { createFileService } from '../../../packages/infrastructure/src/file-adapters.ts';
import type { createPortfolioService } from '../../../packages/infrastructure/src/portfolio-adapters.ts';
import type { createAlertService } from '../../../packages/infrastructure/src/alert-adapters.ts';
import type { createAssistantJobs } from '../../../packages/infrastructure/src/assistant-job-adapters.ts';
import type { createReconciliationService } from '../../../packages/infrastructure/src/reconciliation-adapters.ts';
import type { createLocalPaper } from '../../../packages/infrastructure/src/local-paper-adapters.ts';
import type { createTaskApplication } from '../../../packages/infrastructure/src/task-runtime.ts';
import type { OrderApplication } from '../../../packages/application/src/orders.ts';
import type { OrderMonitor } from '../../../packages/application/src/order-monitor.ts';
import type { TaskContext } from '../../../packages/domain/src/trading-task-ports.ts';
import type { taskToolInventory } from '../../../packages/agent-runtime/src/task-tools.ts';

type PersonalWorkspace = ReturnType<typeof createPersonalWorkspace>;
type TaskApplication = ReturnType<typeof createTaskApplication>;
type ApiStore = HttpAuditStore &
  Parameters<typeof createStrategyArenaAdapter>[0] &
  Parameters<typeof createNotificationRetentionAdapter>[0] &
  Parameters<typeof createChatFeedbackAdapter>[0]['store'] &
  Parameters<typeof createWorkspaceSearchAdapter>[0]['store'] &
  Parameters<typeof createSharePreviewAdapter>[0]['store'] &
  Parameters<typeof createLedgerBindingAdapter>[0]['store'] &
  Parameters<typeof createExecutionBudgets>[0]['store'];

/** Host selection, never the TradingService or a runtime/service locator. */
export interface ApiCompositionInput {
  readonly personalJournal?: boolean;
  readonly stockBasis?: Pick<OptionsLedger, 'previewStockBasis' | 'saveStockBasis'>;
  readonly longOption?: Pick<
    OptionsLedger,
    'longOptionContext' | 'previewLongOption' | 'saveLongOption'
  >;
  readonly ledgerOptionOpen?: Pick<
    OptionsLedger,
    'optionOpenContext' | 'previewOptionOpen' | 'saveOptionOpen'
  >;
  readonly ledgerOptionClose?: Pick<
    OptionsLedger,
    'optionCloseContext' | 'previewOptionClose' | 'saveOptionClose'
  >;
  readonly ledgerDelivery?: Pick<
    OptionsLedger,
    'deliveryContext' | 'previewDelivery' | 'saveDelivery'
  >;
  readonly brokerReadConnection?: Pick<
    BrokerReadConnectionService,
    'read' | 'connect' | 'disconnect' | 'observeSession'
  >;
  readonly ledgerCorrections?: Pick<
    OptionsLedger,
    | 'correctionContext'
    | 'previewCorrection'
    | 'saveCorrection'
    | 'correctionReversalContext'
    | 'previewCorrectionReversal'
    | 'saveCorrectionReversal'
  >;
  readonly ledgerOpening?: Pick<OptionsLedger, 'previewOpeningCoverage' | 'saveOpeningCoverage'>;
  readonly config: DeploymentConfiguration;
  readonly store: ApiStore;
  now(): number;
  readLedger(): unknown;
  capabilities(): unknown;
  readonly framework: unknown;
  readonly runnerAvailable: boolean;
  failure(error: unknown): unknown;
  inventory(): ReturnType<typeof taskToolInventory>;
  readonly holdingsReports: ReturnType<typeof createAccountServices>['holdingsReports'];
  readonly accounts: Pick<
    ReturnType<typeof createAccountServices>['accounts'],
    'list' | 'listSnapshots' | 'snapshot' | 'getSnapshot'
  >;
  readonly conversations: PersonalWorkspace['conversations'];
  readonly preferences: PersonalWorkspace['preferences'];
  readonly inbox: Pick<PersonalWorkspace['inbox'], 'markRead'>;
  readonly chatTurns: Pick<ReturnType<typeof createChatTurnService>, 'send'>;
  readonly chatJobs: ReturnType<typeof createChatJobs>;
  readonly workspace: Pick<
    ReturnType<typeof createWorkspaceFeatures>,
    | 'searchChats'
    | 'forkChat'
    | 'trashChat'
    | 'restoreChat'
    | 'describeNative'
    | 'exportNative'
    | 'listShares'
    | 'revokeShare'
    | 'readShare'
    | 'getProfile'
    | 'updateProfile'
  >;
  readonly researchMemory: Pick<
    ReturnType<typeof createResearchMemoryAdapter>,
    'read' | 'save' | 'remove'
  >;
  readonly watchlist: ReturnType<typeof createWatchlistAdapter>;
  readonly files: Pick<
    ReturnType<typeof createFileService>,
    'list' | 'import' | 'importDocument' | 'get' | 'inspectEvents' | 'exportChat'
  >;
  readonly portfolios: Pick<ReturnType<typeof createPortfolioService>, 'list' | 'save' | 'get'>;
  readonly alerts: Pick<
    ReturnType<typeof createAlertService>,
    'list' | 'create' | 'update' | 'evaluate'
  >;
  readonly assistantJobs: Pick<
    ReturnType<typeof createAssistantJobs>,
    'list' | 'configure' | 'run'
  >;
  readonly orderMonitor: Pick<OrderMonitor, 'status' | 'watch'>;
  readonly reconciliation: Pick<
    ReturnType<typeof createReconciliationService>,
    'list' | 'get' | 'create' | 'review' | 'humanResolution'
  >;
  readonly conditions?: Pick<
    ConditionalPaperAdapter,
    'list' | 'get' | 'create' | 'cancel' | 'evaluate'
  >;
  readonly paper: Pick<
    ReturnType<typeof createLocalPaper>,
    | 'accounts'
    | 'createAccount'
    | 'orders'
    | 'expireDayOrders'
    | 'preview'
    | 'confirm'
    | 'cancel'
    | 'fill'
  >;
  readonly orders: Pick<
    OrderApplication,
    'list' | 'get' | 'upsert' | 'prepare' | 'refresh' | 'previewEdit'
  >;
  readonly humanOrders: OrderApplication['human'];
  readonly tasks: TaskApplication['tasks'];
  readonly library: TaskApplication['library'];
  readonly strategyControls: TaskApplication['strategyControls'];
  readonly strategyAllocation?: TaskApplication['strategyAllocation'];
}

const human = Object.freeze({ actor: 'human' as const, authority: 'HUMAN_UI' as const });
const fail = (code: string, message: string, status?: number): TradingError =>
  new TradingError(code, message, status);
const libraryScopes = Object.freeze([
  'portfolio',
  'broker',
  'ledger',
  'files',
  'trade',
  'localRead',
  'localWrite',
  'shell',
  'resources',
]);
function requireCapability<T>(value: T | null, name: string): T {
  if (value === null) throw new TradingError('CAPABILITY_UNAVAILABLE', `${name}尚未配置。`, 503);
  return value;
}

/** Typed HTTP composition. Route authentication supplies human context; tasks receive no approval ports. */
export function composeApiPorts(dependencies: ApiCompositionInput): TradingApiPorts {
  const longOption = dependencies.longOption
    ? createLongOptionAdapter({
        ledger: dependencies.longOption,
        store: dependencies.store,
        allowedAccountIds: () => journalAccounts(dependencies),
      })
    : null;
  const optionOpen = dependencies.ledgerOptionOpen
    ? createLedgerOptionOpenAdapter({
        ledger: dependencies.ledgerOptionOpen,
        store: dependencies.store,
        allowedAccountIds: () => journalAccounts(dependencies),
      })
    : null;
  const optionClose = dependencies.ledgerOptionClose
    ? createLedgerOptionCloseAdapter({
        ledger: dependencies.ledgerOptionClose,
        store: dependencies.store,
        allowedAccountIds: () => journalAccounts(dependencies),
      })
    : null;
  const delivery = dependencies.ledgerDelivery
    ? createLedgerDeliveryAdapter({
        ledger: dependencies.ledgerDelivery,
        store: dependencies.store,
        allowedAccountIds: () => [
          ...new Set([
            ...(dependencies.config.providers.ibkr?.accountIds ?? []),
            ...(dependencies.config.execution.ibkr?.accountIds ?? []),
          ]),
        ],
      })
    : null;
  const privateRecords = createPersonalRecordAdapter(dependencies.store, dependencies.now);
  const personalData = createPersonalDataAdapter(dependencies.store, dependencies.now);
  const budgetReadAccounts = (): readonly string[] => {
    const provider = dependencies.config.providers;
    if (provider.mode !== 'synthetic') return provider.ibkr?.accountIds ?? [];
    const accounts = provider.fixtures['broker.accounts'];
    const snapshot = provider.fixtures['broker.snapshot'];
    return [snapshot, ...(Array.isArray(accounts) ? accounts : [])].flatMap((q) =>
      q && typeof q === 'object' && 'accountId' in q && typeof q.accountId === 'string'
        ? [q.accountId]
        : [],
    );
  };
  const trackingSource: ProtectionSource = {
    readAccounts: budgetReadAccounts,
    liveAccounts: () =>
      dependencies.config.providers.mode === 'live'
        ? (dependencies.config.providers.ibkr?.accountIds ?? [])
        : [],
    allowFixture: dependencies.config.providers.mode === 'synthetic',
    connectionIdentity: () => [
      dependencies.config.providers.ibkr?.baseUrl ?? '',
      dependencies.config.execution.ibkr?.baseUrl ?? '',
    ],
    async capture(accountId, signal) {
      const captured = await dependencies.accounts.snapshot(
        { accountId },
        { actor: 'human', allowedScopes: ['broker', 'portfolio'], signal },
      );
      return captured.id;
    },
  };
  const budgets = createExecutionBudgets({
    source: trackingSource,
    store: dependencies.store,
    now: dependencies.now,
    allowedAccounts: () =>
      dependencies.config.execution.mode === 'IBKR_PAPER'
        ? (dependencies.config.execution.ibkr?.accountIds ?? [])
        : [],
  });
  const allocationFunding = createAllocationFunding({
    reviewedProtection: budgets.reviewedProtection.bind(budgets),
    trackingSource,
    store: dependencies.store,
    now: () => dependencies.now(),
    fixture: false,
    liveAccounts: () =>
      dependencies.config.providers.mode === 'live'
        ? (dependencies.config.providers.ibkr?.accountIds ?? [])
        : [],
    readAccounts: budgetReadAccounts,
    executionAccounts: () =>
      dependencies.config.execution.mode === 'IBKR_PAPER'
        ? (dependencies.config.execution.ibkr?.accountIds ?? [])
        : [],
  });
  const allocationContext = (
    input: unknown,
    context: HumanRequestContext,
  ): AllocationHumanContext => ({
    allowedScopes: AllocationReadSchema.parse({
      allowedScopes:
        input && typeof input === 'object' && 'allowedScopes' in input ? input.allowedScopes : [],
    }).allowedScopes,
    authority: 'HUMAN_UI' as const,
    signal: context.signal,
    traceId: context.traceId,
  });
  const allocation = (): NonNullable<TaskApplication['strategyAllocation']> =>
    requireCapability(dependencies.strategyAllocation ?? null, '跨策略资金计划');
  return {
    requestAudit: createHttpRequestAudit(dependencies.store),
    ...(dependencies.brokerReadConnection
      ? {
          brokerReadConnection: {
            read: (input, context) =>
              dependencies.brokerReadConnection!.read({
                authority: 'HUMAN_UI',
                allowedScopes: input.allowedScopes,
                signal: context.signal,
              }),
            connect: (input, context) =>
              dependencies.brokerReadConnection!.connect(input, {
                authority: 'HUMAN_UI',
                allowedScopes: input.allowedScopes,
                signal: context.signal,
              }),
            disconnect: (input, context) =>
              dependencies.brokerReadConnection!.disconnect(input, {
                authority: 'HUMAN_UI',
                allowedScopes: input.allowedScopes,
                signal: context.signal,
              }),
          },
        }
      : {}),
    ...(dependencies.stockBasis
      ? { stockCosts: bindStockCostPorts(dependencies, dependencies.stockBasis) }
      : {}),
    ...(longOption
      ? {
          longOption: {
            context: (input, context) =>
              longOption.context(input, { authority: 'HUMAN_UI', signal: context.signal }),
            preview: (input, context) =>
              longOption.preview(input, { authority: 'HUMAN_UI', signal: context.signal }),
            save: (input, context) =>
              longOption.save(input, { authority: 'HUMAN_UI', signal: context.signal }),
          },
        }
      : {}),
    ...(optionOpen
      ? {
          ledgerOptionOpen: {
            context: (input, context) =>
              optionOpen.context(input, { authority: 'HUMAN_UI', signal: context.signal }),
            preview: (input, context) =>
              optionOpen.preview(input, { authority: 'HUMAN_UI', signal: context.signal }),
            save: (input, context) =>
              optionOpen.save(input, { authority: 'HUMAN_UI', signal: context.signal }),
          },
        }
      : {}),
    ...(optionClose
      ? {
          ledgerOptionClose: {
            context: (input, context) =>
              optionClose.context(input, { authority: 'HUMAN_UI', signal: context.signal }),
            preview: (input, context) =>
              optionClose.preview(input, { authority: 'HUMAN_UI', signal: context.signal }),
            save: (input, context) =>
              optionClose.save(input, { authority: 'HUMAN_UI', signal: context.signal }),
          },
        }
      : {}),
    ...(delivery
      ? {
          ledgerDelivery: {
            context: (input, context) =>
              delivery.context(input, { authority: 'HUMAN_UI', signal: context.signal }),
            preview: (input, context) =>
              delivery.preview(input, { authority: 'HUMAN_UI', signal: context.signal }),
            save: (input, context) =>
              delivery.save(input, { authority: 'HUMAN_UI', signal: context.signal }),
          },
        }
      : {}),
    personalRecords: {
      list: (input, context) =>
        privateRecords.list(input, {
          authority: 'HUMAN_UI',
          humanSessionId: context.humanSessionId,
          signal: context.signal,
        }),
      prepare: (input, context) =>
        privateRecords.prepare(input, {
          authority: 'HUMAN_UI',
          humanSessionId: context.humanSessionId,
          signal: context.signal,
        }),
      export: (input, context) =>
        privateRecords.export(input, {
          authority: 'HUMAN_UI',
          humanSessionId: context.humanSessionId,
          signal: context.signal,
        }),
      remove: (input, context) =>
        privateRecords.remove(input, {
          authority: 'HUMAN_UI',
          humanSessionId: context.humanSessionId,
          signal: context.signal,
        }),
    },
    personalData: {
      prepare: (input, context) =>
        personalData.prepare(input, {
          authority: 'HUMAN_UI',
          humanSessionId: context.humanSessionId,
          allowedScopes: input.allowedScopes,
          signal: context.signal,
        }),
      export: (input, context) =>
        personalData.export(input, {
          authority: 'HUMAN_UI',
          humanSessionId: context.humanSessionId,
          allowedScopes: input.allowedScopes,
          signal: context.signal,
        }),
      clear: (input, context) =>
        personalData.clear(input, {
          authority: 'HUMAN_UI',
          humanSessionId: context.humanSessionId,
          allowedScopes: input.allowedScopes,
          signal: context.signal,
        }),
    },
    ...(dependencies.ledgerCorrections
      ? { ledgerCorrections: bindLedgerCorrectionPorts(dependencies.ledgerCorrections) }
      : {}),
    ...(dependencies.ledgerOpening
      ? { ledgerOpening: bindOpeningCoveragePorts(dependencies.ledgerOpening) }
      : {}),
    strategyAllocation: {
      funding: (input, context) => allocationFunding.review(input, context),
      list: (input, context) => allocation().list(allocationContext(input, context)),
      save: (input, context) => allocation().human.save(input, allocationContext(input, context)),
      snapshot: (input, context) =>
        allocation().human.snapshot(input, allocationContext(input, context)),
      pause: (input, context) => allocation().human.pause(input, allocationContext(input, context)),
      resume: (input, context) =>
        allocation().human.resume(input, allocationContext(input, context)),
      run: (input, context) => allocation().human.run(input, allocationContext(input, context)),
      draft: (input, context) => allocation().human.draft(input, allocationContext(input, context)),
    },
    fundingTracking: allocationFunding.tracking,
    paperAmendments: dependencies.humanOrders.amendments,
    paperConversions: dependencies.humanOrders.conversions,
    executionBudgets: {
      review(input, context) {
        return budgets.reviewProtection(input, 'HUMAN_UI', context.signal, context.humanSessionId);
      },
      list(context) {
        context.signal.throwIfAborted();
        return budgets.list();
      },
      save(input, context) {
        context.signal.throwIfAborted();
        return budgets.save(input, 'HUMAN_UI');
      },
    },
    ...bindConversationPorts({
      conversations: dependencies.conversations,
      chatTurns: dependencies.chatTurns,
      chatJobs: dependencies.chatJobs,
    }),
    ...bindResearchPorts({
      accounts: dependencies.accounts,
      conversations: dependencies.conversations,
      store: dependencies.store,
      now: dependencies.now,
      config: dependencies.config,
      workspace: dependencies.workspace,
      researchMemory: dependencies.researchMemory,
      watchlist: dependencies.watchlist,
    }),
    ...bindOrderPorts({
      store: dependencies.store,
      now: dependencies.now,
      readLedger: dependencies.readLedger,
      config: dependencies.config,
      paper: dependencies.paper,
      conditions: dependencies.conditions,
      orders: dependencies.orders,
      humanOrders: dependencies.humanOrders,
    }),
    ...bindAccountPorts({
      personalJournal: dependencies.personalJournal === true,
      now: dependencies.now,
      store: dependencies.store,
      config: dependencies.config,
      readLedger: dependencies.readLedger,
      accounts: dependencies.accounts,
      holdingsReports: dependencies.holdingsReports,
      tasks: dependencies.tasks,
      failure: dependencies.failure,
    }),
    ...bindInboxPorts({
      config: dependencies.config,
      store: dependencies.store,
      now: dependencies.now,
      orders: dependencies.orders,
      reconciliation: dependencies.reconciliation,
      inbox: dependencies.inbox,
    }),
    ...bindLibraryPorts({
      brokerReadConnection: dependencies.brokerReadConnection,
      store: dependencies.store,
      conversations: dependencies.conversations,
      config: dependencies.config,
      library: dependencies.library,
      strategyControls: dependencies.strategyControls,
      files: dependencies.files,
      portfolios: dependencies.portfolios,
      alerts: dependencies.alerts,
      assistantJobs: dependencies.assistantJobs,
      orderMonitor: dependencies.orderMonitor,
      orders: dependencies.orders,
      now: dependencies.now,
    }),
    ...bindBootstrapPorts({
      config: dependencies.config,
      runnerAvailable: dependencies.runnerAvailable,
      capabilities: dependencies.capabilities,
      preferences: dependencies.preferences,
      framework: dependencies.framework,
      inventory: dependencies.inventory,
      tasks: dependencies.tasks,
    }),
  };
}

async function inChatScope<T>(
  service: PersonalWorkspace['conversations'],
  id: string,
  context: HumanRequestContext,
  run: () => T,
): Promise<T> {
  context.signal.throwIfAborted();
  requireChatHistory(service.get(id), context.selectedAccountId);
  const result = await run();
  context.signal.throwIfAborted();
  return result;
}
function bindConversationPorts(
  dependencies: Pick<ApiCompositionInput, 'conversations' | 'chatTurns' | 'chatJobs'>,
): Pick<TradingApiPorts, 'chats' | 'chatJobs'> {
  return {
    chats: {
      list: (input, context) =>
        dependencies.conversations.list(input, context.selectedAccountId ?? null),
      create: (input, context) =>
        dependencies.conversations.create(input, context.selectedAccountId ?? null),
      get: (id) => dependencies.conversations.get(id),
      update: (id, input, context) =>
        inChatScope(dependencies.conversations, id, context, () =>
          dependencies.conversations.update({ id, ...input }),
        ),
      send: (id, input, context) =>
        dependencies.chatTurns.send({ id, ...input }, context.signal, {
          traceId: context.traceId,
          assertCurrent: () => context.signal.throwIfAborted(),
          onEvent: () => {},
        }),
      recover: (id, revision, context) =>
        inChatScope(dependencies.conversations, id, context, () =>
          dependencies.conversations.recover({ id, revision }),
        ),
    },
    chatJobs: {
      start: (chatId, input, context) => dependencies.chatJobs.start(chatId, input, context),
      current: (chatId, context) => dependencies.chatJobs.current(chatId, context),
      history: (input, context) => dependencies.chatJobs.history(input, context),
      read: (input, context) => dependencies.chatJobs.read(input, context),
      cancel: (input, context) => dependencies.chatJobs.cancel(input, context),
      recover: (input, context) => dependencies.chatJobs.recover(input, context),
    },
  };
}

function bindResearchPorts(
  dependencies: Pick<
    ApiCompositionInput,
    | 'store'
    | 'now'
    | 'config'
    | 'workspace'
    | 'researchMemory'
    | 'watchlist'
    | 'conversations'
    | 'accounts'
  >,
): Pick<
  TradingApiPorts,
  'strategyArena' | 'researchMemory' | 'watchlist' | 'workspace' | 'search' | 'shares' | 'profile'
> {
  const arena = createStrategyArenaAdapter(dependencies.store, dependencies.now);
  const localHistory = createLocalStrategyAdapter(dependencies.store, dependencies.now);
  const feedback = createChatFeedbackAdapter({
    store: dependencies.store,
    now: dependencies.now,
    fail,
  });
  const search = createWorkspaceSearchAdapter({ store: dependencies.store, fail });
  const sharing = createSharePreviewAdapter({
    store: dependencies.store,
    now: dependencies.now,
    maxTextBytes: dependencies.config.limits.textFileBytes,
    fail,
  });
  return {
    strategyArena: {
      previewLocal: (input, context) =>
        localHistory.preview(input, { authority: 'HUMAN_UI', signal: context.signal }),
      saveLocal: (input, context) =>
        localHistory.save(input, { authority: 'HUMAN_UI', signal: context.signal }),
      history: (input, context) =>
        arena.history(input, { authority: 'HUMAN_UI', signal: context.signal }),
      importRecord: (input, context) =>
        arena.importRecord(input, { authority: 'HUMAN_UI', signal: context.signal }),
      list: (input, context) =>
        arena.list(input, { authority: 'HUMAN_UI', signal: context.signal }),
      detail: (input, context) =>
        arena.detail(input, {
          authority: 'HUMAN_UI',
          signal: context.signal,
          ...(input.paperCheck || input.paperClose
            ? { selectedAccountId: context.selectedAccountId }
            : {}),
          ...(input.paperCheck
            ? {
                saved: {
                  listSnapshots: dependencies.accounts.listSnapshots,
                  getSnapshot: dependencies.accounts.getSnapshot,
                },
              }
            : {}),
        }),
      follow: (input, context) =>
        arena.follow(input, { authority: 'HUMAN_UI', signal: context.signal }),
    },
    researchMemory: {
      read: (input, context) =>
        dependencies.researchMemory.read(input, { authority: 'HUMAN_UI', signal: context.signal }),
      save: (input, context) =>
        dependencies.researchMemory.save(input, { authority: 'HUMAN_UI', signal: context.signal }),
      remove: (input, context) =>
        dependencies.researchMemory.remove(input, {
          authority: 'HUMAN_UI',
          signal: context.signal,
        }),
    },
    watchlist: {
      search: (input, context) =>
        dependencies.watchlist.search(input, { ...human, signal: context.signal }),
      addPrediction: (input, context) =>
        dependencies.watchlist.add(
          { ...input, key: `predict:${input.platform}:${input.marketId}` },
          { ...human, signal: context.signal },
        ),
      remove: (input, context) =>
        dependencies.watchlist.remove(input, { ...human, signal: context.signal }),
    },
    workspace: {
      searchChats: (input, context) =>
        dependencies.workspace.searchChats(input, context.selectedAccountId ?? null),
      forkChat: (input, context) =>
        inChatScope(dependencies.conversations, input.id, context, () =>
          dependencies.workspace.forkChat(input),
        ),
      trashChat: (id, revision, context) =>
        inChatScope(dependencies.conversations, id, context, () =>
          dependencies.workspace.trashChat({ id, revision }),
        ),
      restoreChat: (id, revision, context) =>
        inChatScope(dependencies.conversations, id, context, () =>
          dependencies.workspace.restoreChat({ id, revision }),
        ),
      describeNative: (id, context) =>
        inChatScope(dependencies.conversations, id, context, () =>
          dependencies.workspace.describeNative({ id }),
        ),
      exportNative: (id, context) =>
        inChatScope(dependencies.conversations, id, context, () =>
          dependencies.workspace.exportNative({ id }),
        ),
      recordFeedback: (input, context) =>
        inChatScope(dependencies.conversations, input.chatId, context, () =>
          feedback.record(input, human),
        ),
    },
    search: {
      run: (input, context) =>
        search.search(input, { ...human, selectedAccountId: context.selectedAccountId ?? null }),
    },
    shares: {
      preview: (input, context) =>
        input.sourceType === 'chat'
          ? inChatScope(dependencies.conversations, input.sourceId, context, () =>
              sharing.preview(input, human),
            )
          : sharing.preview(input, human),
      create: (input, context) =>
        input.sourceType === 'chat'
          ? inChatScope(dependencies.conversations, input.sourceId, context, () =>
              sharing.create(input, human),
            )
          : sharing.create(input, human),
      list: () => dependencies.workspace.listShares(),
      revoke: (id, revision) => dependencies.workspace.revokeShare({ id, revision }),
      readPublic: (token) => dependencies.workspace.readShare(token),
    },
    profile: {
      get: () => dependencies.workspace.getProfile(),
      update: (input) => dependencies.workspace.updateProfile(input),
    },
  };
}

function bindOrderPorts(
  dependencies: Pick<
    ApiCompositionInput,
    'config' | 'paper' | 'conditions' | 'orders' | 'humanOrders' | 'store' | 'now' | 'readLedger'
  >,
): Pick<
  TradingApiPorts,
  'orderStudies' | 'conditionalWorkspace' | 'localPaper' | 'orders' | 'humanOrders' | 'wheelRolls'
> {
  const conditions = dependencies.conditions
    ? createConditionalWorkspaceAdapter({
        conditions: dependencies.conditions,
        store: dependencies.store,
      })
    : undefined;
  const rolls = createWheelRollAdapter({
    store: dependencies.store,
    now: dependencies.now,
    readLedger: dependencies.readLedger,
    allowedAccountIds: () => dependencies.config.execution.ibkr?.accountIds ?? [],
    paperEnabled: () => dependencies.config.execution.mode === 'IBKR_PAPER',
  });
  return {
    orderStudies: createOrderStudyAdapter({
      store: dependencies.store,
      now: dependencies.now,
      configured: () =>
        dependencies.config.execution.mode === 'IBKR_PAPER' && !!dependencies.config.execution.ibkr,
      listed: (accountId) =>
        dependencies.config.execution.ibkr?.accountIds.includes(accountId) ?? false,
    }),
    ...(conditions
      ? {
          conditionalWorkspace: {
            read: (input, context) =>
              conditions.read(input, { authority: 'HUMAN_UI', signal: context.signal }),
            create: (input, context) =>
              conditions.create(input, { authority: 'HUMAN_UI', signal: context.signal }),
            cancel: (id, input, context) =>
              conditions.cancel(id, input, { authority: 'HUMAN_UI', signal: context.signal }),
            evaluate: (id, input, context) =>
              conditions.evaluate(id, input, { authority: 'HUMAN_UI', signal: context.signal }),
          },
        }
      : {}),
    wheelRolls: {
      cash: (id, input, context) =>
        rolls.cash(id, input, { authority: 'HUMAN_UI', signal: context.signal }),
      list: (accountId, context) =>
        rolls.list(accountId, { authority: 'HUMAN_UI', signal: context.signal }),
      create: (input, context) =>
        rolls.create(input, { authority: 'HUMAN_UI', signal: context.signal }),
      recheck: (id, input, context) =>
        rolls.recheck(id, input, { authority: 'HUMAN_UI', signal: context.signal }),
    },
    localPaper: {
      status: () => ({
        mode: dependencies.config.execution.mode,
        enabled: dependencies.config.execution.mode === 'LOCAL_PAPER',
        synthetic: true,
      }),
      accounts: () => dependencies.paper.accounts(),
      createAccount: (input) => dependencies.paper.createAccount(input),
      orders: (id) => {
        dependencies.paper.expireDayOrders();
        return dependencies.paper.orders(id);
      },
      preview: (input) => dependencies.paper.preview(input),
      confirm: (input) => dependencies.paper.confirm(input),
      cancel: (input) => dependencies.paper.cancel(input),
      fill: (input) => dependencies.paper.fill(input),
    },
    orders: {
      previewEdit: (id, input) => dependencies.orders.previewEdit({ id, ...input }),
      list: (input) => dependencies.orders.list(input),
      get: (id) => dependencies.orders.get(id),
      create: (input, context) =>
        dependencies.orders.upsert(
          { fields: input.fields },
          {
            actor: 'human',
            chatId: input.chatId,
            traceId: context.traceId,
          },
        ),
      update: (id, input, context) =>
        dependencies.orders.upsert(
          { id, ...input },
          {
            actor: 'human',
            traceId: context.traceId,
          },
        ),
      prepare: (id, revision, context) =>
        dependencies.orders.prepare({ id, revision }, context.signal),
      discard: (id, revision) => dependencies.humanOrders.discard({ id, revision }),
      refresh: (id, context) => dependencies.orders.refresh({ id }, context.signal),
    },
    humanOrders: {
      inspectHistory: paperActivityAdapter({
        config: dependencies.config,
        store: dependencies.store,
        order: (id) => dependencies.orders.get(id),
        now: () => dependencies.now(),
      }),
      planReplacement: (id, input, context) => {
        context.signal.throwIfAborted();
        return dependencies.humanOrders.planReplacement(id, input);
      },
      createReplacement: (id, revision, context) => {
        context.signal.throwIfAborted();
        return dependencies.humanOrders.createReplacement({ id, revision });
      },
      resources: (id, revision) => dependencies.humanOrders.resources({ id, revision }),
      review: (id, input) => dependencies.humanOrders.review({ id, ...input }),
      release: (id, input, context) => {
        context.signal.throwIfAborted();
        return dependencies.humanOrders.release({ id, ...input });
      },
      confirm: (id, input, context) =>
        dependencies.humanOrders.confirm({ id, ...input }, context.signal),
    },
  };
}

function bindAccountPorts(
  dependencies: Pick<
    ApiCompositionInput,
    | 'store'
    | 'config'
    | 'readLedger'
    | 'accounts'
    | 'holdingsReports'
    | 'tasks'
    | 'failure'
    | 'now'
    | 'personalJournal'
  >,
): Pick<TradingApiPorts, 'positions' | 'ledgerBindings'> {
  const bindings = createLedgerBindingAdapter({
    store: dependencies.store,
    readReceipts: () => dependencies.readLedger(),
    readLedger: () => {
      const view = TaskLedgerViewSchema.parse(dependencies.readLedger());
      return {
        revision: view.revision,
        rows: view.rows.map((row) => ({
          symbol: row.symbol,
          shares: row.positionKnown ? String(row.shares) : null,
          nominalCost: row.positionKnown ? String(row.nominalTotal) : null,
          netPremium: String(row.netPremium),
          positionKnown: row.positionKnown,
          openingCoverage: row.openingCoverage,
          openingCoverageAudit: row.openingCoverageAudit,
        })),
      };
    },
    allowedAccountIds: () => journalAccounts(dependencies),
    createError: fail,
  });
  const bindingContext = (
    context: HumanRequestContext,
  ): TaskContext & { authority: 'HUMAN_UI' } => ({
    allowedScopes: ['ledger', 'broker'],
    authority: 'HUMAN_UI',
    signal: context.signal,
    assertCurrent: () => context.signal.throwIfAborted(),
  });
  return {
    positions: {
      activity(input, context) {
        return readAccountActivity(
          input,
          {
            snapshot: (request, bound) => dependencies.accounts.snapshot(request, bound),
            policy: (id, mode) => accountPolicy(dependencies.config, id, mode),
            now: () => dependencies.now(),
          },
          {
            actor: context.actor,
            allowedScopes: input.allowedScopes,
            traceId: context.traceId,
            signal: context.signal,
          },
        );
      },
      compareStatements(input, context) {
        context.signal.throwIfAborted();
        return compareStatements(input, dependencies.now());
      },
      importContribution(id, input, context) {
        if (input.accountId !== input.evidence.accountId)
          throw new TradingError('ACCOUNT_MISMATCH', '材料不属于当前账户。', 403);
        return dependencies.holdingsReports.importContribution(id, input.revision, input.evidence, {
          authority: 'HUMAN_UI',
          allowedScopes: input.allowedScopes,
          signal: context.signal,
          assertCurrent: () => context.signal.throwIfAborted(),
        });
      },
      report(id, input, context) {
        const record = dependencies.holdingsReports.get(id, {
          allowedScopes: input.allowedScopes,
          signal: context.signal,
        });
        if (reportAccountId(record) !== input.accountId)
          throw new TradingError('ACCOUNT_MISMATCH', '简报不属于当前账户。', 403);
        return record;
      },
      async accounts(_input, context) {
        const snapshots = dependencies.accounts.listSnapshots(
          { limit: 200 },
          { actor: 'human', signal: context.signal },
        );
        try {
          const response = await dependencies.accounts.list(context.signal, { actor: 'human' });
          return {
            accounts: response.data.map((account) => ({
              ...account,
              accessMode: 'READ_ONLY',
              environment: 'UNKNOWN',
              executionPolicy: accountPolicy(dependencies.config, account.accountId, response.mode)
                .executionPolicy,
            })),
            snapshots,
            source: response.source,
            sourceWarnings: response.missing,
            ...(response.checks ? { checks: response.checks } : {}),
            unavailable: null,
          };
        } catch (error) {
          context.signal.throwIfAborted();
          return {
            accounts: [],
            snapshots,
            unavailable: dependencies.failure(error),
            ...(error instanceof BrokerProbeFailure ? { checks: error.checks } : {}),
          };
        }
      },
      brief(input, context) {
        if (!input.accountId) throw new TradingError('ACCOUNT_REQUIRED', '请先选择账户。', 400);
        return dependencies.tasks.prepare_portfolio_brief(
          {
            accountIds: [input.accountId],
            ...(input.snapshotId ? { snapshots: { [input.accountId]: input.snapshotId } } : {}),
            includeNews: false,
          },
          {
            allowedScopes: ['broker', 'portfolio'],
            signal: context.signal,
            traceId: context.traceId,
          },
        );
      },
    },
    ledgerBindings: {
      list: (context) => bindings.list(bindingContext(context)),
      bind: (input, context) => bindings.bind(input, bindingContext(context)),
      unbind: (symbol, input, context) =>
        bindings.unbind({ symbol, ...input }, bindingContext(context)),
    },
  };
}

function bindInboxPorts(
  dependencies: Pick<
    ApiCompositionInput,
    'store' | 'now' | 'orders' | 'reconciliation' | 'inbox' | 'config'
  >,
): Pick<
  TradingApiPorts,
  'phoneAlerts' | 'notificationPush' | 'notificationRetention' | 'inbox' | 'reconciliation'
> {
  const push = createNotificationPushAdapter(
    dependencies.store,
    dependencies.now,
    dependencies.config.notificationDelivery,
  );
  const notificationRetention = createNotificationRetentionAdapter(
    dependencies.store,
    dependencies.now,
  );
  const check = (
    input: { allowedScopes: readonly string[] },
    context: HumanRequestContext,
  ): void => {
    context.signal?.throwIfAborted();
    if (!input.allowedScopes.includes('broker') || !input.allowedScopes.includes('ledger'))
      throw fail('SCOPE_DENIED', '需要独立授权券商快照和账本读取。', 403);
  };
  return {
    reconciliation: {
      resolutionPreview: (input, context) => {
        check(input, context);
        return dependencies.reconciliation.humanResolution.prepare(input, context);
      },
      resolutionApply: (input, context) => {
        check(input, context);
        return dependencies.reconciliation.humanResolution.apply(input, context);
      },
      get: (id, input, context) => {
        check(input, context);
        return dependencies.reconciliation.get(id);
      },
      create: (input, context) => {
        check(input, context);
        const { allowedScopes: _scopes, ...value } = input;
        return dependencies.reconciliation.create(value);
      },
      review: (id, input, context) => {
        check(input, context);
        return dependencies.reconciliation.review({
          id,
          revision: input.revision,
          note: input.note,
        });
      },
    },
    phoneAlerts: createApplePush(dependencies.store, dependencies.now),
    notificationPush: {
      channel: (context) => push.channel(context),
      preview: (input, context) => push.preview(input, context),
      deliver: (input, context) => push.deliver(input, context),
    },
    notificationRetention: {
      policy: () => notificationRetention.policy(human),
      list: (input) => notificationRetention.list(input, human),
      configure: (input) => notificationRetention.configure(input, human),
      preview: () => notificationRetention.preview(human),
      apply: (input) => notificationRetention.apply(input, human),
      restore: (input) => notificationRetention.restore(input, human),
    },
    inbox: {
      notifications: (input) => ({
        items: notificationRetention.list(input, human).items.map(({ id, read }) => ({ id, read })),
      }),
      list: (input) => ({
        notifications: notificationRetention.list(input, human).items,
        orders: dependencies.orders.list(),
        reconciliations: dependencies.reconciliation.list(),
      }),
      read: (id, revision) => dependencies.inbox.markRead({ id, revision }),
    },
  };
}

function bindLibraryPorts(
  dependencies: Pick<
    ApiCompositionInput,
    | 'store'
    | 'conversations'
    | 'config'
    | 'library'
    | 'strategyControls'
    | 'brokerReadConnection'
    | 'files'
    | 'portfolios'
    | 'alerts'
    | 'assistantJobs'
    | 'orderMonitor'
    | 'orders'
    | 'now'
  >,
): Pick<TradingApiPorts, 'library' | 'strategyControls' | 'monitoring' | 'researchFollow'> {
  const researchFollow = createResearchFollowAdapter({
    store: dependencies.store,
    now: dependencies.now,
    readSource(ref, scopes) {
      if (ref.kind === 'STRATEGY') {
        const row = StrategyVersionSchema.parse(
          requireCapability(dependencies.library, '研究库').strategies.get(
            { id: ref.id },
            { allowedScopes: scopes },
          ),
        );
        if (row.id !== ref.id)
          throw new TradingError('FIXED_VERSION_REQUIRED', '请选择不可变策略版本。', 409);
        return {
          version: row.version,
          requiredScopes: row.requiredScopes,
          archived: Boolean(row.archivedAt),
          ready:
            row.status === 'READY' &&
            (row.fields.rulePlan !== undefined || row.parameterSources.weights === 'USER'),
          weights: row.fields.weights ?? null,
          currency: row.fields.currency ?? null,
          rule: row.fields.rulePlan ?? null,
        };
      }
      const row = dependencies.portfolios.get(ref.id, { actor: 'model', allowedScopes: scopes });
      return {
        version: row.revision,
        requiredScopes: row.requiredScopes ?? ['portfolio'],
        archived: false,
        ready: true,
        weights: row.weights,
        currency: null,
        rule: null,
      };
    },
    paperAccountAllowed: (id) =>
      dependencies.config.execution.mode === 'IBKR_PAPER' &&
      dependencies.config.execution.ibkr?.accountIds.includes(id) === true,
    createDraft(input) {
      return z.object({ id: z.string() }).parse(
        dependencies.orders.upsert(
          {
            fields: {
              accountId: input.accountId,
              assetClass: 'STOCK',
              symbol: input.symbol,
              side: input.side,
              positionEffect: input.side === 'BUY' ? 'OPEN' : 'CLOSE',
              quantity: input.quantity,
            },
          },
          { actor: 'human', sourceMessage: input.sourceMessage },
        ),
      );
    },
  });
  const conversationStrategies = createConversationStrategies({
    repository: new SqliteTradingLibraryRepository(dependencies.store),
    assertConversationReadable: (id) => {
      const chat = dependencies.conversations.get(id);
      if (chat.deleted === true) throw new TradingError('CHAT_DELETED', '请先恢复此会话。', 409);
    },
    listMonitors: (context) =>
      requireCapability(dependencies.strategyControls, '策略监控').list(context),
  });
  const monitorContext = (
    request: { allowedScopes: readonly string[] },
    context: HumanRequestContext,
  ): TaskContext & { authority: 'HUMAN_UI' } => ({
    allowedScopes: request.allowedScopes,
    authority: 'HUMAN_UI',
    signal: context.signal,
  });
  const requireMonitoring = (): void => {
    if (!dependencies.config.strategyMonitoring.enabled)
      throw new TradingError('MONITORING_DISABLED', '部署配置已停用策略监控。', 403);
  };
  return {
    researchFollow: {
      share: (input, context) =>
        researchFollow.share(input, { authority: 'HUMAN_UI', signal: context.signal }),
      preview: (input, context) =>
        researchFollow.preview(input, { authority: 'HUMAN_UI', signal: context.signal }),
      read: (input, context) =>
        researchFollow.read(input, { authority: 'HUMAN_UI', signal: context.signal }),
      draft: (input, context) =>
        researchFollow.draft(input, { authority: 'HUMAN_UI', signal: context.signal }),
    },
    library: {
      conversationStrategies: (id, input, context) =>
        inChatScope(dependencies.conversations, id, context, () =>
          conversationStrategies.list(id, input, context.signal),
        ),
      listFiles: () => dependencies.files.list(),
      importFile: (input, context) =>
        dependencies.files.importDocument(input, readPdfText, context.signal),
      getFile: (id) => dependencies.files.get(id),
      inspectFile: (id) => dependencies.files.inspectEvents(id),
      exportChat: (id, context) =>
        inChatScope(dependencies.conversations, id, context, () =>
          dependencies.files.exportChat(id),
        ),
      listPortfolios: () => dependencies.portfolios.list({ actor: 'human' }),
      savePortfolio: (input) => dependencies.portfolios.save(input),
      getPortfolio: (id) => dependencies.portfolios.get(id, { actor: 'human' }),
      listStrategies: (input) =>
        requireCapability(dependencies.library, '研究库').strategies.list(input, {
          allowedScopes: libraryScopes,
        }),
      getStrategy: (id) =>
        requireCapability(dependencies.library, '研究库').strategies.get(
          { id },
          {
            allowedScopes: libraryScopes,
          },
        ),
      listBacktests: () =>
        requireCapability(dependencies.library, '研究库').backtests.list(
          {},
          {
            allowedScopes: libraryScopes,
          },
        ),
      getBacktest: (id) =>
        requireCapability(dependencies.library, '研究库').backtests.get(
          { id },
          {
            allowedScopes: libraryScopes,
          },
        ),
    },
    strategyControls: {
      reviewSession(request, context) {
        const ctx = monitorContext(request, context);
        return reviewMonitorSession(request, ctx, {
          monitor: (id) =>
            requireCapability(dependencies.strategyControls, '策略监控').get({ id }, ctx),
          executionAllowed: (accountId) =>
            dependencies.config.execution.mode === 'IBKR_PAPER' &&
            dependencies.config.execution.ibkr?.environment === 'PAPER' &&
            dependencies.config.execution.ibkr.accountIds.includes(accountId),
          observe: (id) =>
            requireCapability(dependencies.brokerReadConnection ?? null, '券商只读').observeSession(
              id,
              requireCapability(dependencies.config.execution.ibkr, 'PAPER').baseUrl,
              ctx,
            ),
        });
      },
      list: (request, context) => ({
        monitors: requireCapability(dependencies.strategyControls, '策略监控').list(
          monitorContext(request, context),
        ),
        limits: dependencies.config.strategyMonitoring,
      }),
      start: (request, context) => {
        requireMonitoring();
        return requireCapability(dependencies.strategyControls, '策略监控').human.start(
          request.input,
          monitorContext(request, context),
        );
      },
      saveSnapshot: (request, context) =>
        requireCapability(dependencies.strategyControls, '策略监控').human.saveSnapshot(
          request.input,
          monitorContext(request, context),
        ),
      pause: (request, context) =>
        requireCapability(dependencies.strategyControls, '策略监控').human.pause(
          request.input,
          monitorContext(request, context),
        ),
      resume: (request, context) => {
        requireMonitoring();
        return requireCapability(dependencies.strategyControls, '策略监控').human.resume(
          request.input,
          monitorContext(request, context),
        );
      },
      end: (request, context) =>
        requireCapability(dependencies.strategyControls, '策略监控').human.end(
          request.input,
          monitorContext(request, context),
        ),
      replaceSnapshot: (request, context) =>
        requireCapability(dependencies.strategyControls, '策略监控').human.replaceSnapshot(
          request.input,
          monitorContext(request, context),
        ),
      archive: (request, context) =>
        requireCapability(dependencies.strategyControls, '策略监控').human.archive(
          request.input,
          monitorContext(request, context),
        ),
    },
    monitoring: {
      status: () => ({
        alerts: dependencies.alerts.list(),
        jobs: dependencies.assistantJobs.list().items,
        watches: dependencies.orderMonitor.status(),
      }),
      createAlert: (input) => dependencies.alerts.create(input),
      updateAlert: (id, input) => dependencies.alerts.update({ id, ...input }),
      evaluateAlert: (id, context) =>
        dependencies.alerts.evaluate(id, context.signal, context.traceId),
      watchOrder: (id, input) => dependencies.orderMonitor.watch({ id, ...input }),
      configureJob: (input) => dependencies.assistantJobs.configure(input),
      updateJob: (id, input) => dependencies.assistantJobs.configure({ id, ...input }),
      runJob: (id, context) =>
        dependencies.assistantJobs.run(id, context.signal, true, context.traceId),
    },
  };
}

function bindBootstrapPorts(
  dependencies: Pick<
    ApiCompositionInput,
    | 'config'
    | 'runnerAvailable'
    | 'capabilities'
    | 'preferences'
    | 'framework'
    | 'inventory'
    | 'tasks'
  >,
): Pick<TradingApiPorts, 'bootstrap' | 'personalCapabilities' | 'tasks' | 'settings'> {
  return {
    bootstrap: () => ({
      capabilities: dependencies.capabilities(),
      settings: dependencies.preferences.get(),
      runtime: dependencies.framework,
      toolInventory: dependencies.inventory(),
      taskNames: dependencies.inventory().effectiveNames,
    }),
    personalCapabilities: {
      read: () =>
        personalCapabilities({
          brokerConnections: brokerConnections({
            mode: dependencies.config.providers.mode,
            ibkr: !!dependencies.config.providers.ibkr,
            moomoo: !!dependencies.config.providers.moomoo,
            webull: !!dependencies.config.providers.webull,
            rockflow: !!dependencies.config.providers.rockflow,
          }),
          integrations: integrationCapabilities({
            sourceMode: dependencies.config.providers.mode,
            sec: dependencies.config.providers.sec?.enabled === true,
            federalreserve: dependencies.config.providers.federalreserve?.enabled === true,
            taifex: dependencies.config.providers.taifex?.enabled === true,
            alphavantage: dependencies.config.providers.alphavantage?.access,
            twse: dependencies.config.providers.twse?.enabled === true,
            treasury: dependencies.config.providers.treasury?.enabled === true,
            fmp: !!dependencies.config.providers.fmp,
            alpaca: !!dependencies.config.providers.alpaca,
            ibkrRead: !!dependencies.config.providers.ibkr,
            prediction: dependencies.config.providers.predict.enabled,
            syntheticOperations: ReadProviderOperationSchema.options.filter((name) =>
              Object.hasOwn(dependencies.config.providers.fixtures, name),
            ),
            executionMode: dependencies.config.execution.mode,
            paperConfigured: !!dependencies.config.execution.ibkr,
            paperAmendments: !!dependencies.config.execution.ibkr?.amendmentAccountIds?.length,
            paperConversions:
              dependencies.config.execution.ibkr?.conversionLimits?.some(
                (p) =>
                  dependencies.config.providers.ibkr?.baseUrl ===
                    dependencies.config.execution.ibkr?.baseUrl &&
                  dependencies.config.providers.ibkr?.accountIds.includes(p.accountId),
              ) ?? false,
          }),
          model: {
            enabled: dependencies.config.pi.enabled,
            runnerAvailable: dependencies.runnerAvailable,
            maxModelCalls: dependencies.config.pi.maxModelCalls,
            maxToolCalls: dependencies.config.pi.maxToolCalls,
            maxTokens: dependencies.config.pi.maxTokens,
            maxMessages: dependencies.config.pi.maxMessages,
            timeoutMs: dependencies.config.pi.timeoutMs,
          },
          monitoring: {
            enabled: dependencies.config.strategyMonitoring.enabled,
            maxActiveMonitors: dependencies.config.strategyMonitoring.maxActiveMonitors,
            pollMs: dependencies.config.strategyMonitoring.pollMs,
          },
          uploads: {
            requestBytes: dependencies.config.limits.requestBytes,
            textFileBytes: dependencies.config.limits.textFileBytes,
            imageBytes: dependencies.config.limits.imageBytes,
          },
          dataSources: {
            mode: dependencies.config.providers.mode,
            fmp: !!dependencies.config.providers.fmp,
            alpaca: !!dependencies.config.providers.alpaca,
            ibkrRead: !!dependencies.config.providers.ibkr,
            prediction: dependencies.config.providers.predict.enabled,
          },
          execution: dependencies.config.execution.mode,
          remindersEnabled: dependencies.config.scheduler.enabled,
          tradingTaskCount: dependencies.inventory().tradingTaskCount,
        }),
    },
    tasks: dependencies.tasks,
    settings: {
      get: () => dependencies.preferences.get(),
      update: (input) => dependencies.preferences.update(input),
    },
  };
}

export type AllocationHumanContext = {
  allowedScopes: (
    | 'compute'
    | 'market'
    | 'predict'
    | 'trade'
    | 'broker'
    | 'ledger'
    | 'files'
    | 'portfolio'
    | 'resources'
    | 'researchWrite'
    | 'localRead'
    | 'localWrite'
    | 'shell'
  )[];
  traceId?: string;
  authority: 'HUMAN_UI';
  signal: AbortSignal;
};
