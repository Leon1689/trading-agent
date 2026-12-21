import type { ExecutionProtectionService, ReviewedProtection } from './execution-protection.ts';
import type { ProtectionReport } from '../../contracts/src/execution-protection.ts';
import { ProtectionRequestSchema } from '../../contracts/src/execution-protection.ts';
import { ExecutionBudgetSaveSchema } from '../../contracts/src/execution-budget.ts';
import {
  assessExecutionBudget,
  ExecutionBudgetError,
  budgetBlockCode,
} from '../../domain/src/execution-budget.ts';
import type {
  BudgetAssessment,
  BudgetOrder,
  ExecutionBudgetPolicy,
  SavedExecutionBudget,
} from '../../domain/src/execution-budget.ts';

export interface ExecutionBudgetPorts {
  protection: ExecutionProtectionService;
  repository: {
    get(accountId: string): SavedExecutionBudget | null;
    save(policy: ExecutionBudgetPolicy, revision: number): SavedExecutionBudget;
    orders(accountId: string): BudgetOrder[];
    transaction<T>(work: () => T): T;
    audit(accountId: string, revision: number): void;
  };
  allowedAccounts(): readonly string[];
  now(): number;
}
/** Configuration never submits; evaluation is used inside the order's approval transaction. */
export class ExecutionBudgetService {
  private readonly ports: ExecutionBudgetPorts;
  constructor(ports: ExecutionBudgetPorts) {
    this.ports = ports;
  }
  private allowed(accountId: string): void {
    if (!this.ports.allowedAccounts().includes(accountId))
      throw new ExecutionBudgetError('BUDGET_ACCOUNT_SCOPE', '账户不在PAPER执行白名单中。');
  }
  list(): { accountId: string; policy: SavedExecutionBudget | null }[] {
    return this.ports
      .allowedAccounts()
      .map((accountId) => ({ accountId, policy: this.ports.repository.get(accountId) }));
  }
  save(input: unknown, authority: 'HUMAN_UI'): SavedExecutionBudget {
    if (authority !== 'HUMAN_UI')
      throw new ExecutionBudgetError('HUMAN_REQUIRED', '账户额度仅由本人在界面配置。');
    const parsed = ExecutionBudgetSaveSchema.safeParse(input);
    if (!parsed.success)
      throw new ExecutionBudgetError('INVALID_EXECUTION_BUDGET', '额度字段、单位或确认无效。');
    const {
      revision,
      acknowledgedAllocationBasis: _ack,
      acknowledgeProtection: _protection,
      resetProtection,
      removeProtection,
      ...policy
    } = parsed.data;
    this.allowed(policy.accountId);
    return this.ports.repository.transaction(() => {
      const current = this.ports.repository.get(policy.accountId);
      if ((current?.revision ?? 0) !== revision)
        throw new ExecutionBudgetError('VERSION_CONFLICT', '额度版本已变化，请重新读取。');
      if (
        (current?.protection && !policy.protection && !removeProtection) ||
        ((removeProtection || resetProtection) &&
          (!current?.protection || current.status !== 'PAUSED' || policy.status !== 'PAUSED'))
      )
        throw new ExecutionBudgetError(
          'BUDGET_PROTECTION_CHANGE',
          '请先保存暂停状态，单独确认重置或移除保护，再另行恢复。',
        );
      const saved = this.ports.repository.save(policy, revision);
      if (current?.protection || saved.protection)
        this.ports.protection.configure(current, saved, !!resetProtection);
      this.ports.repository.audit(saved.accountId, saved.revision);
      return saved;
    });
  }
  reviewedProtection(
    accountId: string,
    selectionKey: string,
    candidateId?: string,
  ): ReviewedProtection | null {
    this.allowed(accountId);
    return this.ports.protection.reviewed(accountId, selectionKey, candidateId);
  }
  reviewProtection(
    input: unknown,
    actor: string,
    signal: AbortSignal,
    humanSessionId?: string,
  ): Promise<ProtectionReport> {
    const parsed = ProtectionRequestSchema.safeParse(input);
    if (actor !== 'HUMAN_UI' || !parsed.success)
      throw new ExecutionBudgetError('BUDGET_PROTECTION_SCOPE', '仅由本人复核当前账户。');
    this.allowed(parsed.data.accountId);
    return this.ports.protection.review(parsed.data, {
      actor,
      signal,
      ...(humanSessionId ? { humanSessionId } : {}),
    });
  }
  assess(order: BudgetOrder): BudgetAssessment | null {
    const accountId = order.fields.accountId;
    if (!accountId) throw new ExecutionBudgetError('BUDGET_ACCOUNT_SCOPE', '订单缺少账户。');
    const policy = this.ports.repository.get(accountId);
    if (!policy) return null;
    this.allowed(accountId);
    const rows = this.ports.repository.orders(accountId);
    const budget = assessExecutionBudget(policy, rows, order, this.ports.now());
    return policy.protection ? this.ports.protection.apply(policy, rows, order, budget) : budget;
  }
  require(
    order: BudgetOrder,
    expectedPolicyRevision: number | null | undefined,
  ): BudgetAssessment | null {
    const assessment = this.assess(order);
    if ((assessment?.policyRevision ?? null) !== (expectedPolicyRevision ?? null))
      throw new ExecutionBudgetError(
        'BUDGET_POLICY_CHANGED',
        '账户额度已变化，请重新核对并由本人确认。',
      );
    if (assessment?.decision === 'BLOCK')
      throw new ExecutionBudgetError(
        budgetBlockCode(assessment),
        `账户额度阻止提交：${assessment.reasons.join('、')}。`,
      );
    return assessment;
  }
}
