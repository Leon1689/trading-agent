import { useI18n } from '../../shared/i18n.tsx';
import { WheelResearch } from './WheelResearch.tsx';
import type { WheelResearchContext } from './WheelHoldingsBrief.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { EmptyState, ErrorNotice } from '../../shared/ui.tsx';
import { TaskCard } from '../../shared/task-cards.tsx';

/** Mounted only within one explicitly allowed account/snapshot scope. */
export function PortfolioBrief({
  client,
  accountId,
  snapshot,
  hidden,
  onSnapshotRead,
}: {
  client: ApiClient;
  accountId: string;
  snapshot: string;
  hidden: boolean;
  onSnapshotRead: (signal: AbortSignal) => Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [includeWheel, setIncludeWheel] = useState(false);
  const [research, setResearch] = useState<WheelResearchContext | null>(null);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function load(): Promise<void> {
    if (request.current && !request.current.signal.aborted) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setResult(null);
    setResearch(null);
    setError(null);
    try {
      const response = await client.write(
        '/api/tasks/prepare_portfolio_brief',
        {
          input: {
            accountIds: [accountId],
            includeNews: false,
            includeWheel,
            ...(snapshot ? { snapshots: { [accountId]: snapshot } } : {}),
          },
          allowedScopes: ['broker', 'portfolio', ...(includeWheel ? ['ledger'] : [])],
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setResult(response);
      await onSnapshotRead(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (request.current === controller) request.current = null;
    }
  }
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={includeWheel}
          onChange={(event) => {
            request.current?.abort();
            request.current = null;
            setBusy(false);
            setError(null);
            setResult(null);
            setResearch(null);
            setIncludeWheel(event.target.checked);
          }}
        />
        {t('允许本次读取已绑定个人账本，生成Wheel简报')}
      </label>
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => {
            void load();
          }}
        >
          {busy ? t('正在读取…') : snapshot ? t('分析固定快照') : t('读取新快照并生成简报')}
        </button>
      </div>
      <ErrorNotice error={error} />
      {result ? (
        <TaskCard
          result={result}
          hidden={hidden}
          onWheelResearch={includeWheel ? setResearch : undefined}
        />
      ) : (
        <EmptyState title={busy ? t('正在读取授权快照') : t('已允许本次只读研究')}>
          {t('点击读取后才查询；撤销权限或切换账户/快照会移除当前结果，迟到响应不会进入新视图。')}
        </EmptyState>
      )}
      {research && includeWheel && !hidden && (
        <WheelResearch
          key={JSON.stringify([
            research.snapshotId,
            research.symbol,
            research.kind,
            research.kind === 'wheel' ? research.currency : null,
          ])}
          context={research}
          client={client}
          onClose={() => setResearch(null)}
        />
      )}
    </>
  );
}
