import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { PortfolioConcentrationSchema } from '../../../../../packages/contracts/src/portfolio-concentration.ts';

export function PortfolioConcentration({
  value,
  hidden,
}: {
  value: unknown;
  hidden: boolean;
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  if (hidden) return <p>{t('持仓集中度已隐藏。')}</p>;
  const parsed = PortfolioConcentrationSchema.safeParse(value);
  if (!parsed.success)
    return <p className="muted">{t('此结果尚无可核对的集中度数据；不会推算缺失权重。')}</p>;
  const data = parsed.data;
  const units = (amount: string): bigint => {
    const [whole = '0', fraction = ''] = amount.split('.');
    return BigInt(whole) * 100_000_000n + BigInt(fraction.padEnd(8, '0'));
  };
  const rows = [...data.concentration].sort((a, b) => {
    const left = units(a.grossValue);
    const right = units(b.grossValue);
    return left === right ? a.symbol.localeCompare(b.symbol, 'en') : left > right ? -1 : 1;
  });
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 20) - 1));
  return (
    <section
      className="result-section"
      aria-label={t('{currency}持仓集中度', { currency: data.currency })}
    >
      <h4>
        {t('按来源标的分组的市值集中度 ·')} {data.currency}
      </h4>
      <p>
        {t(
          '分母为该币种所有持仓的绝对市值，不包含现金；多空不互相抵消。同代码分组不是已核实的同一底层敞口，期权权利金市值也不等于标的风险。',
        )}
      </p>
      {!data.complete && (
        <p role="status">{t('快照覆盖或市值不完整：只列已知部分，不显示占比。')}</p>
      )}
      {rows.length ? (
        <div
          className="table-scroll"
          role="region"
          aria-label={t('集中度明细，可左右滚动')}
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th>{t('来源标的')}</th>
                <th>{t('已知绝对市值')}</th>
                <th>{t('占该币种总持仓市值')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(current * 20, current * 20 + 20).map((row) => (
                <tr key={row.symbol}>
                  <td>{row.symbol}</td>
                  <td>{row.grossValue}</td>
                  <td>
                    {data.complete && row.weightOfGrossPositions !== null
                      ? `${(100 * row.weightOfGrossPositions).toFixed(2)}%`
                      : t('未知')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{t('没有可展示的已知持仓市值。')}</p>
      )}
      {rows.length > 20 && (
        <div className="toolbar">
          <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>
            {t('上一页集中度')}
          </button>
          <span>
            {current + 1} / {Math.ceil(rows.length / 20)}
          </span>
          <button
            type="button"
            disabled={(current + 1) * 20 >= rows.length}
            onClick={() => setPage(current + 1)}
          >
            {t('下一页集中度')}
          </button>
        </div>
      )}
      <p className="fine-print">
        {t(
          '各账户快照时点见持仓明细；并非跨账户原子快照。未做跨币种换算、ETF穿透、净Delta或风险限额判断。',
        )}
      </p>
    </section>
  );
}
