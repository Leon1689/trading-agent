import { useI18n } from '../../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import { ResearchAllocationSchema } from '../../../../../../packages/contracts/src/research-allocation.ts';
import { document } from '../../../shared/models.ts';

export function ResearchAllocationCard({
  value,
  sources,
}: {
  value: unknown;
  sources: unknown;
}): ReactNode {
  const t = useI18n();
  const parsed = ResearchAllocationSchema.safeParse(value);
  if (!parsed.success)
    return <p role="status">{t('组合预算结果不完整，无法展示金额；请重新核对输入。')}</p>;
  const data = parsed.data;
  const origins = document(sources);
  return (
    <section className="result-section" aria-label={t('研究组合预算与权重')}>
      <h4>{t('研究组合 · 预算与权重')}</h4>
      <p className="fine-print">
        {t('研究提案，不是券商持仓或订单。风险偏好不会被自动转换成收益承诺或资产风险评级。')}
      </p>
      {data.status === 'NEEDS_INPUT' ? (
        <>
          <p>{t('请先补充或修正以下条件，暂不生成分配金额。')}</p>
          <ul>
            {data.issues.map((issue, index) => (
              <li key={index}>{issue.message}</li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p>
            {t('明确预算：')}
            {data.budget} {data.currency}
          </p>
          <div className="table-scroll">
            <table>
              <caption>{t('目标权重与研究预算分配')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('标的')}</th>
                  <th scope="col">{t('权重 / 小数')}</th>
                  <th scope="col">
                    {t('预算金额 /')}
                    {data.currency}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.symbol}>
                    <th scope="row">{row.symbol}</th>
                    <td>{row.weight}</td>
                    <td>{row.amount}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{t('合计')}</th>
                  <td>1</td>
                  <td>{data.total}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="fine-print">
            {t(
              '先按权重分配到0.01预算单位，余量按最大余数分配；余数相同按代码升序。 这只是研究预算精度，不代表该币种的券商结算或最小订单规则。未计费用、价格、股数或换汇。',
            )}
          </p>
        </>
      )}
      <p>
        {t('预算来源：')}
        {origins.budget === 'USER' ? t('本次输入标注为用户提供') : t('尚待核对的提议')}
        {t('；权重来源：')}
        {origins.weights === 'USER' ? t('本次输入标注为用户提供') : t('尚待核对的提议')}。
      </p>
      <p className="fine-print">
        {t(
          '来源标记是研究记录，不能代替人工确认。保存仅创建未运行版本；任何交易仍需收件箱逐笔确认。',
        )}
      </p>
    </section>
  );
}
