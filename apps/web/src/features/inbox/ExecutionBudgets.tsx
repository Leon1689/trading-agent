import {
  ProtectionFields,
  ExecutionProtectionReview,
  ProtectionStamp,
} from './ExecutionProtection.tsx';
import { brokerReadChanged } from '../../shared/broker-read-events.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { z } from 'zod';
import {
  BudgetAssessmentSchema,
  ExecutionBudgetListSchema,
  SavedExecutionBudgetSchema,
} from '../../../../../packages/contracts/src/execution-budget.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { budgetDollars, executionBudgetInput } from './execution-budget-input.ts';
type Policy = z.infer<typeof SavedExecutionBudgetSchema>;
export function ExecutionBudgetSummary({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const result = BudgetAssessmentSchema.safeParse(value);
  if (!result.success)
    return <p className="fine-print">{t('未取得账户共享额度核对结果；不表示账户资金充足。')}</p>;
  const row = result.data;
  return (
    <section aria-label={t('账户共享额度核对')}>
      <h4>{t('账户共享额度 · 版本 {revision}', { revision: row.policyRevision })}</h4>
      <p>
        {t('本单计入后现金额度：{used} / {limit} USD', {
          used: budgetDollars(row.nextCashMinor),
          limit: budgetDollars(row.cashLimitMinor),
        })}
      </p>
      <p>
        {t('频率窗口 {minutes} 分钟：{count} / {limit} 单', {
          minutes: row.windowMs / 60000,
          count: row.ordersInWindow,
          limit: row.maxOrdersPerWindow,
        })}
      </p>
      {row.protection && <ProtectionStamp proof={row.protection} />}
      {row.nextShares.map((share) => (
        <p key={share.symbol}>
          {t('{symbol} 股份额度：{quantity} / {limit}', {
            symbol: share.symbol,
            quantity: share.quantity,
            limit: share.limit ?? t('未配置'),
          })}
        </p>
      ))}
      <p>{t('该额度是额外的个人分配限制，不是券商可用余额或保证金；费用为明确配置的预留。')}</p>
      {row.reasons.length > 0 && <p>{row.reasons.join('、')}</p>}
    </section>
  );
}
function BudgetForm({
  client,
  accountId,
  policy,
  onSaved,
}: {
  client: ApiClient;
  accountId: string;
  policy: Policy | null;
  onSaved(): void;
}): ReactNode {
  const t = useI18n();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await client.write(
        '/api/execution-budgets',
        executionBudgetInput(form, accountId, policy?.revision ?? 0),
        SavedExecutionBudgetSchema,
        'PUT',
      );
      brokerReadChanged('protection-read');
      onSaved();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={(event) => {
        void save(event);
      }}
    >
      <h4>
        {accountId} · IBKR PAPER ·{' '}
        {policy ? t('版本 {revision}', { revision: policy.revision }) : t('尚未配置')}
      </h4>
      <div className="form-grid">
        <label>
          {t('现金分配上限 / USD')}
          <input
            name="cash"
            required
            defaultValue={policy ? budgetDollars(policy.cashLimitMinor) : ''}
          />
        </label>
        <label>
          {t('每笔费用预留 / USD')}
          <input
            name="fee"
            required
            defaultValue={policy ? budgetDollars(policy.feeReserveMinor) : ''}
          />
        </label>
        <label>
          {t('窗口分钟')}
          <input
            name="minutes"
            type="number"
            min="1"
            step="1"
            required
            defaultValue={policy ? policy.windowMs / 60000 : ''}
          />
        </label>
        <label>
          {t('窗口最多提交单数')}
          <input
            name="frequency"
            type="number"
            min="1"
            step="1"
            required
            defaultValue={policy?.maxOrdersPerWindow ?? ''}
          />
        </label>
        <label>
          {t('额度状态')}
          <select name="status" defaultValue={policy?.status ?? 'PAUSED'}>
            <option value="PAUSED">{t('暂停新增提交')}</option>
            <option value="ACTIVE">{t('按明确额度约束')}</option>
          </select>
        </label>
      </div>
      <label>
        {t('股份分配上限（每行：标的代码 股数；留空不允许消耗股份）')}
        <textarea
          name="shares"
          defaultValue={
            policy?.shareLimits.map((row) => `${row.symbol} ${row.shares}`).join('\n') ?? ''
          }
        />
      </label>
      <ProtectionFields policy={policy} />
      <label className="check">
        <input type="checkbox" name="ack" required />
        {t(
          '我已核对这些个人分配额度与费用预留。成交和部分成交占用继续计入，不能将额度当成券商现金或持仓。',
        )}
      </label>
      <ErrorNotice error={error} />
      <button disabled={busy} type="submit">
        {t('保存额度与状态')}
      </button>
    </form>
  );
}
export function ExecutionBudgets({
  client,
  onChanged,
  activeAccount = '',
  selectionRevision = 0,
}: {
  activeAccount?: string;
  selectionRevision?: number;
  client: ApiClient;
  onChanged(): void;
}): ReactNode {
  const t = useI18n();
  const [rows, setRows] = useState<z.infer<typeof ExecutionBudgetListSchema> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setRows(null);
    setError(null);
    void client
      .get('/api/execution-budgets', ExecutionBudgetListSchema, abort.signal)
      .then((value) => {
        if (!abort.signal.aborted) setRows(value);
      })
      .catch((failure) => {
        if (!abort.signal.aborted) setError(failure);
      });
    return () => abort.abort();
  }, [client, epoch]);
  return (
    <section className="panel" aria-label={t('账户共享交易额度')}>
      <h3>{t('账户共享交易额度')}</h3>
      <p>
        {t(
          '同一PAPER账户的所有策略共用额度。保存不会提交订单；暂停仍允许撤单和拒绝券商警告。额度修改使旧确认失效。',
        )}
      </p>
      <p>
        {t(
          '只在已明确配置的账户启用。个人分配额度和可选的快照保护均不提供连续实时亏损限制。未知和部分成交继续占用，只有核实零成交的终止记录释放。',
        )}
      </p>
      <p>
        {t(
          '释放额度必须有完整终态快照、零成交及零剩余；Inactive 不等于确认取消。已有券商编号、回执或提交记录的订单不会被略过，缺失提交时点或数量矛盾会阻断新增提交。',
        )}
      </p>
      <ErrorNotice error={error} />
      {rows?.length === 0 && (
        <p>{t('尚未配置PAPER执行账户白名单；可继续使用其他只读和本地研究功能。')}</p>
      )}
      {rows?.map((row) => (
        <section key={`${row.accountId}:${row.policy?.revision ?? 0}`}>
          <BudgetForm
            client={client}
            {...row}
            onSaved={() => {
              setEpoch((value) => value + 1);
              onChanged();
            }}
          />
          {row.policy?.protection &&
            (activeAccount === row.accountId && selectionRevision > 0 ? (
              <ExecutionProtectionReview
                client={client}
                policy={row.policy}
                selectionRevision={selectionRevision}
                key={selectionRevision}
              />
            ) : (
              <p>{t('先选择该账户再复核整户保护。')}</p>
            ))}
        </section>
      ))}
    </section>
  );
}
