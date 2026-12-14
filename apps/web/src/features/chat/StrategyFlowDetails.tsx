import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ArenaDetail } from '../../../../../packages/contracts/src/strategy-arena.ts';
import { useI18n } from '../../shared/i18n.tsx';

function money(cents: bigint): string {
  const absolute = cents < 0n ? -cents : cents;
  return `${cents < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

export function StrategyFlowDetails({
  adjustment,
  currency,
}: {
  adjustment: NonNullable<ArenaDetail['cashFlowAdjustment']>;
  currency: string | null;
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const count = adjustment.flows.length;
  const net = adjustment.flows.reduce((sum, flow) => sum + BigInt(flow.amountCents), 0n);
  return (
    <section className="strategy-flow-detail" aria-label={t('外部现金流与计算口径')}>
      <h4>{t('外部现金流与计算口径')}</h4>
      <p>
        {t(
          '本人声明全部外部现金流发生在各区间收益形成后、区间末估值前；时点和完整性未由券商验证。',
        )}
      </p>
      <p>
        {t(
          '每段收益因子 =（末值 − 该边界净入金）/ 前值，区间收益为各段因子连乘减一。回撤依据调整后的连乘路径；逐日原始估值仍包含出入金。',
        )}
      </p>
      <p>
        {t('外部现金流来源：')}
        {adjustment.sourceRef}
      </p>
      <p>
        {t('所选区间含 {count} 笔外部现金流；净入金 {amount} {currency}。', {
          count,
          amount: money(net),
          currency: currency ?? t('未知'),
        })}
      </p>
      <p>
        {t(
          '正数为入金，负数为出金；不包含起日收盘及更早的现金流。收益比例使用浮点计算，现金流金额保持整数分。',
        )}
      </p>
      <ul>
        {adjustment.flows.slice(page * 20, (page + 1) * 20).map((flow) => (
          <li key={flow.id}>
            {flow.date} · {flow.id} · {money(BigInt(flow.amountCents))} {currency}
          </li>
        ))}
      </ul>
      {count > 20 && (
        <div className="actions">
          <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
            {t('上一页')}
          </button>
          <span>{t('第 {page} 页', { page: page + 1 })}</span>
          <button
            type="button"
            disabled={(page + 1) * 20 >= count}
            onClick={() => setPage(page + 1)}
          >
            {t('下一页')}
          </button>
        </div>
      )}
    </section>
  );
}
