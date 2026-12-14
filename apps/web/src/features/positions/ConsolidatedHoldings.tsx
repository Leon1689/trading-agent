import { ComparisonFields } from './ComparisonFields.tsx';
import { comparisonInput } from './account-comparison-input.ts';
import { StatementComparison } from './StatementComparison.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { localizedDisplay } from '../../shared/models.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { TaskCard } from '../../shared/task-cards.tsx';
import { consolidationInput } from './consolidation-input.ts';
import type { SnapshotChoice } from './consolidation-input.ts';

type Choice = SnapshotChoice & { asOf?: unknown; receivedAt?: unknown };

function ConsolidatedRead({
  client,
  selections,
  snapshots,
  hidden,
}: {
  client: ApiClient;
  selections: Record<string, string>;
  snapshots: readonly Choice[];
  hidden: boolean;
}): ReactNode {
  const t = useI18n();
  const [result, setResult] = useState<TaskResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState(false);
  function clear(): void {
    request.current?.abort();
    request.current = null;
    setError(null);
    setResult(null);
    setBusy(false);
  }
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function load(form: FormData): Promise<void> {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const input = consolidationInput(selections, snapshots, compare ? 1 : 2);
      const comparison = compare ? comparisonInput(form, selections, snapshots) : undefined;
      const value = await client.write(
        '/api/tasks/prepare_portfolio_brief',
        {
          input: comparison ? { ...input, comparison } : input,
          allowedScopes: comparison ? ['broker', 'portfolio', 'compute'] : ['broker', 'portfolio'],
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setResult(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (request.current === controller) request.current = null;
    }
  }
  return (
    <>
      <form
        className="account-comparison"
        onChange={clear}
        onSubmit={(event) => {
          event.preventDefault();
          void load(new FormData(event.currentTarget));
        }}
      >
        {!hidden && (
          <label className="check">
            <input
              type="checkbox"
              checked={compare}
              onChange={(event) => setCompare(event.target.checked)}
            />
            {t('允许本次计算，用统一资产标识和指定汇率对照。')}
          </label>
        )}
        {compare && <ComparisonFields selections={selections} snapshots={snapshots} />}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? t('正在核对固定快照…') : t('生成多账户汇总')}
        </button>
      </form>
      <ErrorNotice error={error} />
      {result && <TaskCard result={result} hidden={hidden} />}
    </>
  );
}

export function ConsolidatedHoldings({
  client,
  snapshots,
  hidden,
}: {
  client: ApiClient;
  snapshots: readonly Choice[];
  hidden: boolean;
}): ReactNode {
  const t = useI18n();
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const accountIds = [
    ...new Set(snapshots.flatMap((item) => (item.accountId ? [item.accountId] : []))),
  ];
  return (
    <section className="panel" aria-label={t('多账户固定快照')}>
      <h3>{t('多账户固定快照')}</h3>
      <p>
        {t(
          '每个账户选择一份已保存快照。仅合计时点、环境和完整性可核对的数据；不同币种分别展示，不自动换汇。',
        )}
      </p>
      {accountIds.length < 2 && (
        <p role="status">{t('当前不足两个账户的可用快照。请先在各账户中明确读取并保存快照。')}</p>
      )}
      <p className="muted">{t('如只分析一个账户，选择一份快照并启用统一资产计算即可。')}</p>
      {accountIds.map((accountId, index) => (
        <label key={accountId}>
          {hidden ? t('账户 {index}', { index: index + 1 }) : accountId}
          <select
            value={selections[accountId] ?? ''}
            onChange={(event) => {
              setSelections((previous) => ({ ...previous, [accountId]: event.target.value }));
              setConsent(false);
            }}
          >
            <option value="">{t('不纳入本次汇总')}</option>
            {snapshots
              .filter((item) => item.accountId === accountId)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {localizedDisplay(item.asOf ?? item.receivedAt, t)}
                  {hidden ? '' : ` · ${item.id}`}
                </option>
              ))}
          </select>
        </label>
      ))}
      <label className="check">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
        />
        {t('允许本次所选账户的私人持仓分析；只读取已有快照，不授予交易执行。')}
      </label>
      {consent && (
        <ConsolidatedRead
          key={JSON.stringify([selections, snapshots, hidden])}
          client={client}
          selections={selections}
          snapshots={snapshots}
          hidden={hidden}
        />
      )}
      {!hidden && <StatementComparison client={client} />}
    </section>
  );
}
