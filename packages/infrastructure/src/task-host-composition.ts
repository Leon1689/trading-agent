import { isIbkrPaperAccountId } from '../../contracts/src/account-id.ts';
import { createTaskApplication } from './task-runtime.ts';
import type { TaskRuntimeInput } from './task-runtime.ts';
import type { TaskDraftAccess } from './task-capability-adapters.ts';
import type {
  TaskToolBindings,
  TaskToolDefinition,
  TaskToolOptions,
} from '../../contracts/src/task-tool.ts';

/** Legacy order host selection: deliberately excludes human approval and raw transport methods. */
export interface TaskHostOrders extends Pick<
  TaskDraftAccess,
  'enabled' | 'get' | 'upsert' | 'prepare' | 'refresh'
> {
  config?: { execution?: { mode?: string; ibkr?: { accountIds?: readonly string[] } | null } };
  gateway: TaskDraftAccess['contracts'];
}
export interface TaskHostInput extends Omit<TaskRuntimeInput, 'drafts'> {
  trades?: TaskHostOrders | null;
}
export type TaskHostRuntime = ReturnType<typeof createTaskApplication> & {
  modelTools(options: TaskToolOptions): TaskToolDefinition[];
  inventory: TaskToolBindings['inventory'];
};

/** Both the main host and legacy import use this assembly and the same injected registry. */
export function createTaskHost(input: TaskHostInput, bindings: TaskToolBindings): TaskHostRuntime {
  const { trades, ...applicationInput } = input;
  const drafts: TaskDraftAccess | undefined = trades
    ? {
        enabled: () => trades.enabled(),
        isPaperAccountAllowed: (accountId) =>
          trades.config?.execution?.mode === 'IBKR_PAPER' &&
          isIbkrPaperAccountId(accountId) &&
          trades.config.execution.ibkr?.accountIds?.includes(accountId) === true,
        get: (id) => trades.get(id),
        upsert: (value, context) => trades.upsert(value, context),
        prepare: (value, signal, guard) => trades.prepare(value, signal, guard),
        refresh: (value, signal, guard) => trades.refresh(value, signal, guard),
        contracts: {
          search: (symbol, signal) => trades.gateway.search(symbol, signal),
          options: (query, signal) => trades.gateway.options(query, signal),
        },
      }
    : undefined;
  const runtime = createTaskApplication({ ...applicationInput, drafts });
  return {
    ...runtime,
    modelTools: (options) => bindings.createTools(runtime.tasks, options),
    inventory: bindings.inventory,
  };
}
