import { DiagnosticIdSchema } from '../../contracts/src/task-diagnostics.ts';
import { createStrategyAllocationAdapter } from './strategy-allocation-adapters.ts';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import type { TaskRunner } from '../../application/src/tasks/common.ts';
import { StrategyMonitoringSettingsSchema } from '../../contracts/src/strategy-monitor-api.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import type { TradingTaskDependencies } from '../../domain/src/trading-task-ports.ts';
import type { StrategyControlsDependencies } from '../../domain/src/strategy-controls.ts';
import { createTradingLibraryAdapter } from './trading-library-adapters.ts';
import type { TradingLibraryStore } from './trading-library-adapters.ts';
import { createStrategyControlsAdapter } from './strategy-control-adapters.ts';
import type { StrategyControlStore } from './strategy-control-adapters.ts';
import { createAccountServices } from './account-adapters.ts';
import type { AccountReadStore } from './account-adapters.ts';
import type { FileLimits } from './file-adapters.ts';
import {
  createTaskDocuments,
  createTaskLedgerReader,
  createTaskStrategyAdapter,
} from './task-record-adapters.ts';
import type { TaskRecordStore } from './task-record-adapters.ts';
import {
  createTaskCalculations,
  createTaskOrderPorts,
  createTaskProviderPorts,
  createTaskSnapshotReader,
} from './task-capability-adapters.ts';
import type {
  TaskAccountReader,
  TaskDraftAccess,
  TaskProviderReader,
} from './task-capability-adapters.ts';

export interface TaskRuntimeInput {
  store?: TaskRecordStore & TradingLibraryStore & StrategyControlStore & AccountReadStore;
  providers?: TaskProviderReader;
  ledger?: { view(): unknown };
  drafts?: TaskDraftAccess;
  accounts?: TaskAccountReader;
  limits?: FileLimits;
  strategyMonitoring?: z.input<typeof StrategyMonitoringSettingsSchema>;
  accountIds?: readonly string[];
  now?: () => number;
  allocationSchedulingEnabled?: () => boolean;
}
/** Compose adapters once. Business modules receive only the capabilities they actually use. */
export function createTaskApplication(input: TaskRuntimeInput): TaskApplication {
  const { store, providers, ledger, drafts, accounts, limits } = input;
  const now = input.now ?? Date.now;
  const settings = StrategyMonitoringSettingsSchema.parse(input.strategyMonitoring ?? {});
  const library = store
    ? createTradingLibraryAdapter({
        store,
        now,
        createError: (code, message, status) => new TradingError(code, message, status),
      })
    : null;
  const strategyControls = store
    ? createStrategyControlsAdapter({
        store,
        now,
        ...settings,
        isPaperAccountAllowed: (accountId) => drafts?.isPaperAccountAllowed(accountId) === true,
        ...(drafts
          ? {
              createDraft: (
                value: Parameters<NonNullable<StrategyControlsDependencies['createDraft']>>[0],
                correlation?: Parameters<
                  NonNullable<StrategyControlsDependencies['createDraft']>
                >[1],
              ) => {
                drafts.enabled();
                return z.object({ id: z.string().min(1) }).parse(
                  drafts.upsert(
                    { fields: value.fields },
                    {
                      actor: 'model',
                      traceId: correlation?.traceId,
                      taskId: correlation?.taskId,
                      sourceMessage: `Strategy monitor ${value.monitorId}; immutable version ${value.strategyVersionId}; signal ${value.signalKey}; planned timing ${JSON.stringify(value.executionPlan)}; no broker scheduled order; draft only, not approved`,
                    },
                  ),
                );
              },
            }
          : {}),
      })
    : null;
  const strategyAllocation = store
    ? createStrategyAllocationAdapter({
        store,
        now,
        allowedAccount: (accountId) => drafts?.isPaperAccountAllowed(accountId) === true,
        schedulingEnabled: input.allocationSchedulingEnabled ?? (() => false),
        createDraft: ({ accountId, reportId, adjustment }, correlation) => {
          if (!drafts) throw new TradingError('CAPABILITY_UNAVAILABLE', '订单草稿尚未配置。', 503);
          drafts.enabled();
          const cents = BigInt(adjustment.priceMinor);
          const option = adjustment.option;
          const strike = BigInt(option?.strikeMinor ?? 0);
          if (adjustment.quantity > 1_000_000 || cents >= 10_000_000_000n)
            throw new TradingError(
              'ALLOCATION_DRAFT_LIMIT',
              '调整数量或限价超出草稿范围，请先调整计划。',
              409,
            );
          return z.object({ id: z.string() }).parse(
            drafts.upsert(
              {
                fields: {
                  accountId,
                  symbol: option?.underlyingSymbol ?? adjustment.symbol,
                  assetClass: option ? 'OPTION' : 'STOCK',
                  ...(option
                    ? {
                        expiration: option.expiration,
                        right: option.right,
                        multiplier: option.multiplier,
                        strike: `${strike / 100n}.${String(strike % 100n).padStart(2, '0')}`,
                      }
                    : {}),
                  side: adjustment.side,
                  positionEffect: adjustment.side === 'BUY' ? 'OPEN' : 'CLOSE',
                  quantity: adjustment.quantity,
                  currency: 'USD',
                  type: 'LIMIT',
                  limitPrice: `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`,
                },
              },
              {
                actor: 'human',
                traceId: correlation?.traceId,
                taskId: correlation?.taskId,
                sourceMessage: `Allocation report ${reportId}; user snapshot estimates; ${adjustment.assetClass ?? 'STOCK'} ${adjustment.symbol}; contract, fresh broker preview and Human in the loop required`,
              },
            ),
          );
        },
      })
    : null;
  const dependencies: TradingTaskDependencies = {
    now,
    createId: randomUUID,
    calculations: createTaskCalculations(),
  };
  if (providers) {
    const { market, prediction } = createTaskProviderPorts({
      request: (operation, args, context) => providers.request(operation, args, context),
    });
    const directory = providers.secIssuer?.bind(providers);
    if (directory) market.secIssuer = (symbol, context) => directory(symbol, context.signal);
    const readOptions = providers.ibkrOptions?.bind(providers);
    if (readOptions)
      market.ibkrOptions = (accountId, query, context) =>
        readOptions(accountId, query, context.signal);
    dependencies.market = market;
    dependencies.prediction = prediction;
  }
  if (accounts)
    dependencies.accounts = createTaskSnapshotReader({
      snapshot: (args, context) => accounts.snapshot(args, context),
    });
  else if (providers && store) {
    const reader = createAccountServices({
      store,
      broker: {
        accounts: (signal) => providers.request('broker.accounts', {}, { signal }),
        snapshot: (accountId, signal) =>
          providers.request('broker.snapshot', { accountId }, { signal }),
      },
      allowedAccountIds: () => providers.readAccountIds?.() ?? input.accountIds ?? [],
      listLimit: limits?.listLimit ?? 200,
      fail: (code, message, status) => new TradingError(code, message, status),
    }).accounts;
    dependencies.accounts = createTaskSnapshotReader({ snapshot: reader.snapshot });
  }
  if (ledger)
    dependencies.ledger = createTaskLedgerReader({
      view: () => ledger.view(),
      ...(store
        ? { getBinding: (symbol: string) => store.get('ledgerAccountBinding', symbol) }
        : {}),
    });
  if (store && library) {
    dependencies.backtests = { saveRun: (value, context) => library.saveRun(value, context) };
    dependencies.strategies = createTaskStrategyAdapter({
      get: (kind, id) => store.get(kind, id),
      put: (kind, id, body, revision) => store.put(kind, id, body, revision),
      transaction: (work) => store.transaction(work),
    });
    dependencies.documents = createTaskDocuments(
      {
        require: (kind, id) => store.require(kind, id),
        list: (kind, page) => store.list(kind, page),
        put: (kind, id, body, revision) => store.put(kind, id, body, revision),
      },
      limits,
    );
  }
  if (drafts) dependencies.orders = createTaskOrderPorts(drafts, now);
  const core = createTradingTasks(dependencies);
  const audited =
    (run: TaskRunner, name: keyof typeof core): TaskRunner =>
    async (value, context) => {
      context.signal?.throwIfAborted();
      context.assertCurrent?.();
      const invocationId = randomUUID();
      const taskId = randomUUID();
      const traceId = DiagnosticIdSchema.parse(context.traceId ?? invocationId);
      const taskContext = { ...context, taskId, traceId };
      const inputHash = createHash('sha256').update(JSON.stringify(value)).digest('hex');
      store?.append({
        operation: 'task.start',
        task: name,
        invocationId,
        traceId,
        taskId,
        inputHash,
      });
      try {
        const result = await run(value, taskContext);
        store?.append({
          operation: 'task.end',
          task: name,
          invocationId,
          taskId: result.taskId,
          traceId,
          accountContexts: result.diagnostics?.accounts ?? null,
          status: result.status,
          effects: result.effects,
          ...(result.status === 'BLOCKED'
            ? { code: result.missing[0]?.field ?? 'TASK_BLOCKED' }
            : {}),
        });
        return result;
      } catch (error) {
        const parsed = z.object({ code: z.string().regex(/^[A-Z_]{1,64}$/) }).safeParse(error);
        store?.append({
          operation: 'task.end',
          task: name,
          invocationId,
          taskId,
          traceId,
          status: 'FAILED',
          code: parsed.success ? parsed.data.code : 'TASK_FAILED',
        });
        throw error;
      }
    };
  return {
    library,
    strategyControls,
    strategyAllocation,
    tasks: {
      research_market: audited(core.research_market, 'research_market'),
      assess_position: audited(core.assess_position, 'assess_position'),
      suggest_cc_roll: audited(core.suggest_cc_roll, 'suggest_cc_roll'),
      suggest_csp: audited(core.suggest_csp, 'suggest_csp'),
      design_strategy: audited(core.design_strategy, 'design_strategy'),
      backtest_strategy: audited(core.backtest_strategy, 'backtest_strategy'),
      draft_order: audited(core.draft_order, 'draft_order'),
      reconcile_account: audited(core.reconcile_account, 'reconcile_account'),
      research_prediction: audited(core.research_prediction, 'research_prediction'),
      prepare_portfolio_brief: audited(core.prepare_portfolio_brief, 'prepare_portfolio_brief'),
    },
  };
}

export interface TaskApplication {
  library: ReturnType<typeof createTradingLibraryAdapter> | null;
  strategyControls: ReturnType<typeof createStrategyControlsAdapter> | null;
  strategyAllocation: ReturnType<typeof createStrategyAllocationAdapter> | null;
  tasks: ReturnType<typeof createTradingTasks>;
}
