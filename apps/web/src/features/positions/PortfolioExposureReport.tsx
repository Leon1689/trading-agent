import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { PortfolioExposureReportSchema } from '../../../../../packages/contracts/src/portfolio-exposure.ts';
export function PortfolioExposureReport({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const reasons: Record<string, string> = {
    MARKET_VALUE_MISSING: t('市值未知'),
    VALUATION_TIME_MISSING_STALE_OR_FUTURE: t('估值时点缺失、过期或晚于核对时点'),
    FX_MISSING: t('缺少明确方向的汇率'),
    FX_TIME_STALE_OR_FUTURE: t('汇率过期或晚于核对时点'),
    COMPOSITION_INCOMPLETE: t('ETF成分权重未覆盖全部净值'),
    OPTION_RISK_NOT_PREMIUM_VALUE: t('期权权利金市值不能代替底层风险'),
    ASSET_RISK_UNSUPPORTED: t('此类资产未建立风险映射'),
    MAPPING_MISSING_STALE_OR_FUTURE: t('底层映射缺失、过期或晚于核对时点'),
    INSTRUMENT_MAPPING_CONFLICT: t('同一合约身份存在冲突映射'),
  };

  const [page, setPage] = useState(0);
  const parsed = PortfolioExposureReportSchema.safeParse(value);
  if (!parsed.success) return <p role="status">{t('敞口报告格式无法核对，不展示推算金额。')}</p>;
  const data = parsed.data;
  const current = Math.min(page, Math.max(0, Math.ceil(data.groups.length / 20) - 1));
  return (
    <section
      className="result-section portfolio-exposure-report"
      aria-label={t('重复底层敞口报告')}
    >
      <h4>
        {t('重复底层敞口与币种换算 ·')} {data.baseCurrency}
      </h4>
      <p>
        {t('输入声明未独立核实：')}
        {data.inputSource}
        {t('。核对时点')} {data.valuationAt}
        {t('；估值、映射与汇率最多相差')} {data.maxAgeSeconds} {t('秒。')}
      </p>
      <p>
        {t('已知可换算持仓绝对市值')} {data.grossConvertedValue}
        {t('；已映射')} {data.grossMappedValue}
        {t('；可换算但未映射')} {data.grossUnmappedValue}
        {t('。缺汇率或估值的持仓未计入这些金额，不按零处理。')}
      </p>
      {!data.complete && (
        <p role="status">{t('输入覆盖不完整：只展示已知部分，全组合占比和门槛判断保持未知。')}</p>
      )}
      <p>
        {t('分母不含现金，多空不抵消；门槛为本人明确填写的')} {data.maxGrossWeight}
        {t(
          '。占比显示为近似值，是否超过门槛按精确金额计算。完整仅指本次输入可计算，不证明实际持仓或ETF来源完整。',
        )}
      </p>
      {data.groups.length ? (
        <div
          className="table-scroll"
          role="region"
          aria-label={t('底层敞口明细，可左右滚动')}
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th>{t('底层身份 / 标签')}</th>
                <th>{t('重复来源')}</th>
                <th>{t('净额 / 绝对金额')}</th>
                <th>{t('绝对占比 / 门槛')}</th>
                <th>{t('逐项依据')}</th>
              </tr>
            </thead>
            <tbody>
              {data.groups.slice(current * 20, current * 20 + 20).map((group) => (
                <tr key={group.underlyingId}>
                  <td>
                    {group.underlyingId}
                    <br />
                    {group.labels.join(' / ')}
                  </td>
                  <td>{group.duplicateExposure ? t('存在重复敞口') : t('单一已知来源')}</td>
                  <td>
                    {group.signedBaseValue} / {group.grossBaseValue}
                  </td>
                  <td>
                    {group.grossWeight === null
                      ? t('未知')
                      : `${(group.grossWeight * 100).toFixed(4)}%`}
                    <br />
                    {group.aboveLimit === null
                      ? t('未知')
                      : group.aboveLimit
                        ? t('超过所选门槛')
                        : t('未超过所选门槛')}
                  </td>
                  <td>
                    <details>
                      <summary>
                        {t('查看 {count} 项依据', { count: group.contributions.length })}
                      </summary>
                      <ul>
                        {group.contributions.map((row) => (
                          <li key={JSON.stringify([row.accountRef, row.positionRef])}>
                            {row.accountRef} / {row.positionRef} · {row.instrumentId} ({row.symbol}
                            )：{row.signedBaseValue}
                            {t('；分配权重')} {row.weight}；{row.mappingSource} · {row.mappingAsOf}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{t('没有可计算的底层映射。')}</p>
      )}
      {data.groups.length > 20 && (
        <div className="toolbar">
          <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>
            {t('上一页敞口')}
          </button>
          <span>
            {current + 1} / {Math.ceil(data.groups.length / 20)}
          </span>
          <button
            type="button"
            disabled={(current + 1) * 20 >= data.groups.length}
            onClick={() => setPage(current + 1)}
          >
            {t('下一页敞口')}
          </button>
        </div>
      )}
      <details>
        <summary>{t('逐项估值、汇率与缺项（{count}）', { count: data.positions.length })}</summary>
        <ul>
          {data.positions.map((row) => (
            <li key={JSON.stringify([row.accountRef, row.positionRef])}>
              {row.accountRef} / {row.positionRef} · {row.symbol}：
              {row.signedMarketValue ?? t('未知')} {row.currency}
              {t('，估值')} {row.valuedAt ?? t('未知')}
              {t('；换算后')} {row.signedBaseValue ?? t('未知')} {data.baseCurrency}。
              {row.currency === data.baseCurrency
                ? t('同币种，无需汇率。')
                : row.fx
                  ? `1 ${row.fx.from} = ${row.fx.rate} ${row.fx.to}；${row.fx.source} · ${row.fx.asOf}。`
                  : t('没有可用汇率。')}
              {row.reasons.map((reason) => (
                <span key={reason}>
                  {' '}
                  {reasons[reason] ?? t('未识别的缺项，请核对原始材料。')}。
                </span>
              ))}
            </li>
          ))}
        </ul>
      </details>
      <p className="fine-print">
        {t(
          '仅一层、未加杠杆的股票净值权重拆分，不递归穿透、不推断同名证券身份，不是净Delta、损失预测或交易建议。未读取券商、改变仓位或提交订单。',
        )}
      </p>
    </section>
  );
}
