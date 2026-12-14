import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { TaskWorkbench } from '../chat/TaskWorkbench.tsx';
import { TaskCard } from '../../shared/task-cards.tsx';
import type { WheelResearchContext } from './WheelHoldingsBrief.tsx';
export function WheelResearch({
  client,
  context,
  onClose,
}: {
  client: ApiClient;
  context: WheelResearchContext;
  onClose: () => void;
}): ReactNode {
  const t = useI18n();
  const [compute, setCompute] = useState(false);
  const [market, setMarket] = useState(false);
  const [result, setResult] = useState<TaskResult | null>(null);
  const scopes = [
    'broker',
    'portfolio',
    'ledger',
    ...(compute ? ['compute'] : []),
    ...(market ? ['market'] : []),
  ];
  return (
    <section className="panel" aria-label={t('固定持仓研究')}>
      <h3>
        {context.symbol} ·{' '}
        {context.kind === 'wheel'
          ? t('按合约试算净 Delta')
          : context.kind === 'cc'
            ? t('CC滚动')
            : t('CSP分析')}
      </h3>
      <p>
        {t('沿用已授权账户')} {context.accountId} {t('和快照')} {context.snapshotId}
        {t('。只预填身份，不自动填入风险参数或拟收权利金。')}
      </p>
      <button type="button" onClick={onClose}>
        {t('关闭持仓研究')}
      </button>
      <label className="check">
        <input
          type="checkbox"
          checked={compute}
          onChange={(event) => {
            setCompute(event.target.checked);
            setResult(null);
          }}
        />
        {t('允许本次确定性计算')}
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={market}
          onChange={(event) => {
            setMarket(event.target.checked);
            setResult(null);
          }}
        />
        {t('允许本次市场数据研究')}
      </label>
      {compute ? (
        <TaskWorkbench
          key={scopes.join(',')}
          client={client}
          scopes={scopes}
          accountId={context.accountId}
          fixedWheelContext={context}
          onResult={setResult}
        />
      ) : (
        <p>{t('启用计算后填写研究参数；不会发送订单。')}</p>
      )}
      {result && <TaskCard result={result} />}
    </section>
  );
}
