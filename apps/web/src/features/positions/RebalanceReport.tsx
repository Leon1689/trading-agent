import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import { RebalanceReportSchema } from '../../../../../packages/contracts/src/rebalance-report.ts';
import { NumberGrid } from '../../shared/valuation.tsx';

export function RebalanceReport({
  value,
  hidden = false,
}: {
  value: unknown;
  hidden?: boolean;
}): ReactNode {
  const t = useI18n();
  if (hidden) return <p>{t('再平衡研究已隐藏；恢复显示后才能查看金额、数量和权重。')}</p>;
  const parsed = RebalanceReportSchema.safeParse(value);
  if (!parsed.success)
    return (
      <p role="status">
        {t('历史再平衡结果缺少核对字段或金额不一致；请重新运行明确情景，原记录仍保留。')}
      </p>
    );
  const report = parsed.data;
  const percentage = (number: number): string => `${(number * 100).toFixed(2)}%`;
  return (
    <section className="result-section" aria-label={t('再平衡研究结果')}>
      <h3>
        {t('再平衡研究 ·')}
        {report.currency}
      </h3>
      <p>
        {t('来源声明：')}
        {report.inputSource ?? t('未提供')}
        {t('· 输入数据时间：')}
        {report.asOf ?? t('未知')}
      </p>
      <p className="fine-print">
        {t(
          '人工或模型填写的情景，未独立核实为实际持仓或有效报价；不同币种、ETF穿透及期权风险未包含。',
        )}
      </p>
      <NumberGrid
        value={report}
        fields={[
          ['initialNav', t('情景初始净值')],
          ['initialCash', t('情景现金')],
          ['estimatedFees', t('计划费用')],
          ['projectedCash', t('假设全部完成后的现金')],
          ['projectedNav', t('扣费后情景净值')],
        ]}
      />
      <p>
        {t('目标现金权重：')}
        {percentage(report.targetCashWeight)}
        {t('。按整股计算，保守预留费用和最小交易金额会使结果偏离目标。')}
      </p>
      <div
        className="table-scroll"
        role="region"
        aria-label={t('再平衡权重差异表，可左右滚动')}
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>{t('标的')}</th>
              <th>{t('原股数')}</th>
              <th>{t('假设后股数')}</th>
              <th>{t('原权重')}</th>
              <th>{t('目标')}</th>
              <th>{t('假设后权重')}</th>
            </tr>
          </thead>
          <tbody>
            {report.projected.map((row) => (
              <tr key={row.symbol}>
                <td>{row.symbol}</td>
                <td>{row.initialQuantity ?? t('未记录')}</td>
                <td>{row.quantity}</td>
                <td>
                  {row.initialWeight === undefined ? t('未记录') : percentage(row.initialWeight)}
                </td>
                <td>{percentage(row.targetWeight)}</td>
                <td>{percentage(row.projectedWeight)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h4>{t('研究中的买卖差异')}</h4>
      <p className="fine-print">
        {t(
          '假设先卖出再买入，卖出收入只用于本情景测算，尚未成为可用资金。以下不是已保存订单，不能直接提交。',
        )}
      </p>
      {report.orders.length ? (
        <div
          className="table-scroll"
          role="region"
          aria-label={t('再平衡买卖差异表，可左右滚动')}
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th>{t('标的')}</th>
                <th>{t('方向')}</th>
                <th>{t('股数')}</th>
                <th>{t('输入单价')}</th>
                <th>{t('名义金额')}</th>
                <th>{t('费用')}</th>
              </tr>
            </thead>
            <tbody>
              {report.orders.map((row) => (
                <tr key={row.symbol}>
                  <td>{row.symbol}</td>
                  <td>{row.side === 'BUY' ? t('买入') : t('卖出')}</td>
                  <td>{row.quantity}</td>
                  <td>{row.limitPrice}</td>
                  <td>{row.notional}</td>
                  <td>{row.estimatedFees}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{t('当前参数没有生成买卖差异。')}</p>
      )}
      {report.skipped.length > 0 && (
        <ul>
          {report.skipped.map((row) => (
            <li key={`${row.symbol}:${row.side}`}>
              {row.symbol}：
              {
                {
                  BELOW_MINIMUM: t('低于最小交易金额'),
                  FEE_EXCEEDS_PROCEEDS: t('卖出金额不足支付费用'),
                  CASH_COVERAGE: t('情景现金不足'),
                }[row.reason]
              }
            </li>
          ))}
        </ul>
      )}
      <p>
        {t(
          '未生成订单、未提交交易。实际操作仍需重新核对账户、报价、占用与风险，再逐笔在界面 Human in the loop 确认。',
        )}
      </p>
    </section>
  );
}
