import { AccountComparisonView } from './AccountComparisonView.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { WheelHoldingsBrief } from './WheelHoldingsBrief.tsx';
import type { WheelResearchContext } from './WheelHoldingsBrief.tsx';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { localizedDisplay, documents, document } from '../../shared/models.ts';
import { NumberGrid } from '../../shared/valuation.tsx';
import { readDisplayPreference, writeDisplayPreference } from '../../shared/display-preferences.ts';
import { PortfolioConcentration } from './PortfolioConcentration.tsx';

export function PortfolioBriefResult({
  data,
  hidden,
  onWheelResearch,
}: {
  data: Record<string, unknown>;
  hidden: boolean;
  onWheelResearch?: (context: WheelResearchContext) => void;
}): ReactNode {
  const t = useI18n();
  const holdingsId = useId();
  const [expanded, setExpanded] = useState(() => readDisplayPreference('positionsExpanded', true));
  const [saved, setSaved] = useState(true);
  function toggle(): void {
    const next = !expanded;
    setExpanded(next);
    setSaved(writeDisplayPreference('positionsExpanded', next));
  }
  return (
    <>
      {data.comparison !== undefined && (
        <AccountComparisonView value={data.comparison} hidden={hidden} />
      )}
      {data.consolidation !== undefined && (
        <p role="status">
          {t('来源模式：')}
          {localizedDisplay(document(data.consolidation).mode, t)}
          {t('；账户环境：')}
          {localizedDisplay(document(data.consolidation).environment, t)}。
          {document(data.consolidation).compatible === true
            ? t('快照元数据兼容。')
            : t('快照不兼容，仅展示分户明细，汇总金额不可用。')}
          {t('统一时点：')}
          {localizedDisplay(document(data.consolidation).commonAsOf, t)}
        </p>
      )}
      {documents(data.currencies).map((item, index) => (
        <section key={index}>
          <h4>{localizedDisplay(item.currency, t)}</h4>
          <NumberGrid
            hidden={hidden}
            value={item}
            fields={[
              ['reportedCash', t('现金')],
              ['netPositionValue', t('持仓净市值')],
              ['netAssetValue', t('已报现金与持仓合计')],
            ]}
          />
          <PortfolioConcentration value={item} hidden={hidden} />
        </section>
      ))}
      <button type="button" aria-expanded={expanded} aria-controls={holdingsId} onClick={toggle}>
        {expanded ? t('收起持仓明细') : t('展开持仓明细')}
      </button>
      {!saved && <p role="status">{t('浏览器未允许保存显示偏好；本次选择仍然有效。')}</p>}
      {expanded && (
        <div id={holdingsId} className="portfolio-holdings">
          {documents(data.accounts).map((account, index) => (
            <section key={index}>
              <h4>
                {hidden ? t('账户已隐藏') : localizedDisplay(account.accountId, t)} ·{' '}
                {localizedDisplay(account.mode, t)}
              </h4>
              <p className="muted">
                {t('快照时点：')}
                {localizedDisplay(account.asOf, t)}
              </p>
              <p className="muted">
                {t('来源：')}
                {hidden ? '••••' : localizedDisplay(account.source, t)} {t('· 环境：')}
                {localizedDisplay(account.environment, t)} {t('· 收到时间：')}
                {localizedDisplay(account.receivedAt, t)}
              </p>
              {documents(account.cash).map((cash, cashIndex) => (
                <p key={cashIndex}>
                  {localizedDisplay(cash.currency, t)} {t('现金：')}
                  {hidden ? '••••' : localizedDisplay(cash.cash, t)}
                </p>
              ))}
              <div
                className="table-scroll"
                role="region"
                aria-label={t('持仓明细表，可左右滚动')}
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th>{t('标的')}</th>
                      <th>{t('数量')}</th>
                      <th>{t('币种')}</th>
                      <th>{t('市值')}</th>
                      <th>{t('券商原始成本')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {documents(account.positions).map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        <td>{localizedDisplay(row.symbol ?? row.instrumentId, t)}</td>
                        <td>{hidden ? '••••' : localizedDisplay(row.quantity, t)}</td>
                        <td>{localizedDisplay(row.currency, t)}</td>
                        <td>{hidden ? '••••' : localizedDisplay(row.marketValue, t)}</td>
                        <td>
                          {hidden
                            ? '••••'
                            : localizedDisplay(
                                row.brokerCostBasis ?? row.averageCost ?? row.avgCost,
                                t,
                              )}
                          {!hidden && typeof row.costBasisUnit === 'string' && (
                            <small>{row.costBasisUnit}</small>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}
      {documents(data.wheel).map((value, index) => (
        <WheelHoldingsBrief
          key={index}
          value={value}
          hidden={hidden}
          onResearch={onWheelResearch}
        />
      ))}
      <p className="fine-print">
        {t(
          '不同币种不直接相加；现金与持仓合计不代表券商净清算值，未纳入未提供的负债及应计项目。券商成本不是个人 Wheel 成本。未提供日变化或FX时点时不推算。',
        )}
      </p>
    </>
  );
}
