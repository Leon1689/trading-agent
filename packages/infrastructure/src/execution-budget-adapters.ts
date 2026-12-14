import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { ExecutionBudgetService } from '../../application/src/execution-budget.ts';
import type { ExecutionBudgetPorts } from '../../application/src/execution-budget.ts';
import { createExecutionProtection } from './execution-protection-adapter.ts';
import type { ProtectionSource } from './execution-protection-adapter.ts';
import { ProtectionStateSchema } from '../../contracts/src/execution-protection.ts';
import { SavedExecutionBudgetSchema } from '../../contracts/src/execution-budget.ts';
import { OrderRecordSchema } from '../../contracts/src/orders.ts';
import { ExecutionBudgetError } from '../../domain/src/execution-budget.ts';
import type { BudgetOrder, SavedExecutionBudget } from '../../domain/src/execution-budget.ts';
interface BudgetStore {
  db: DatabaseSync;
  require(kind: string, id: string): unknown;
  put(kind: string, id: string, body: object, revision: number): unknown;
  append(value: object): unknown;
  transaction<T>(work: () => T): T;
}
const ids = z.array(z.object({ id: z.string() }));
export function createExecutionBudgets(input: {
  store: BudgetStore;
  source?: ProtectionSource;
  allowedAccounts(): readonly string[];
  now(): number;
}): ExecutionBudgetService {
  const store = input.store;
  function parsePolicy(value: unknown): SavedExecutionBudget {
    const parsed = SavedExecutionBudgetSchema.safeParse(value);
    if (!parsed.success)
      throw new ExecutionBudgetError('BUDGET_RECORD_INVALID', '账户额度记录损坏，未修改原件。');
    if (parsed.data.id !== parsed.data.accountId)
      throw new ExecutionBudgetError('BUDGET_RECORD_INVALID', '账户额度身份冲突。');
    return parsed.data;
  }
  const repository: ExecutionBudgetPorts['repository'] = {
    get(accountId) {
      const found = store.db
        .prepare("SELECT id FROM records WHERE kind='executionBudget' AND id=?")
        .get(accountId);
      const policy = found ? parsePolicy(store.require('executionBudget', accountId)) : null;
      const marked = store.db
        .prepare("SELECT id FROM records WHERE kind='executionProtection' AND id=?")
        .get(accountId);
      const state = marked
        ? ProtectionStateSchema.safeParse(store.require('executionProtection', accountId))
        : null;
      if (
        (state && (!state.success || state.data.id !== accountId)) ||
        !!policy?.protection !== !!(state?.success && state.data.phase !== 'DISABLED')
      )
        throw new ExecutionBudgetError(
          'BUDGET_PROTECTION_STATE',
          '账户额度与保护记录不一致，请保留原件并核对。',
        );
      return policy;
    },
    save: (policy, revision) =>
      parsePolicy(store.put('executionBudget', policy.accountId, policy, revision)),
    orders(accountId): BudgetOrder[] {
      const rows = ids.parse(
        store.db
          .prepare(
            "SELECT id FROM records WHERE kind='tradeIntent' AND json_extract(body,'$.fields.accountId')=? ORDER BY id LIMIT 20001",
          )
          .all(accountId),
      );
      if (rows.length > 20000)
        throw new ExecutionBudgetError(
          'BUDGET_HISTORY_LIMIT',
          '订单历史超出核对上限，不能截断后放行。',
        );
      return rows.map(({ id }) => {
        const parsed = OrderRecordSchema.safeParse(store.require('tradeIntent', id));
        if (!parsed.success)
          throw new ExecutionBudgetError('BUDGET_ORDER_INVALID', '订单历史损坏，无法核对额度。');
        return parsed.data;
      });
    },
    transaction: (work) => store.transaction(work),
    audit: (accountId, revision) => {
      store.append({
        operation: 'execution.budget.configure',
        actor: 'human',
        accountId,
        revision,
        status: 'OK',
        orderSubmitted: false,
      });
    },
  };
  return new ExecutionBudgetService({
    repository,
    protection: createExecutionProtection(input, repository),
    allowedAccounts: input.allowedAccounts,
    now: input.now,
  });
}
