import { WheelDelta } from '../../shared/WheelDelta.tsx';
import { CollateralIssue } from '../../shared/WheelCollateral.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import { WheelBriefSchema } from '../../../../../packages/contracts/src/wheel-brief.ts';
import { NumberGrid } from '../../shared/valuation.tsx';
export type WheelResearchContext = {
  accountId: string;
  snapshotId: string;
  symbol: string;
} & (
  | { kind: 'cc' | 'csp' }
  | {
      kind: 'wheel';
      currency: string;
      legs: { instrumentId: string; right: 'CALL' | 'PUT' | null }[];
    }
);
export function WheelHoldingsBrief({
  value,
  hidden,
  onResearch,
}: {
  value: unknown;
  hidden: boolean;
  onResearch?: (context: WheelResearchContext) => void;
}): ReactNode {
  const t = useI18n();
  const parsed = WheelBriefSchema.safeParse(value);
  if (!parsed.success) return <p className="notice">{t('Wheel简报数据无法核验。')}</p>;
  const data = parsed.data;
  return (
    <section className="result-section" aria-label={t('Wheel持仓简报')}>
      <h4>Wheel · {hidden ? t('账户已隐藏') : data.accountId}</h4>
      <p>
        {t('持仓时点：')}
        {data.asOf ?? t('未知')} {t('· 来源：')}
        {hidden ? '••••' : (data.source ?? t('未知'))} {t('· 获取：')}
        {data.receivedAt ?? t('未知')}
      </p>
      <p>
        {t('个人账本版本：')}
        {data.ledgerRevision ?? t('未知')}{' '}
        {t('· 账本业务时点未知；固定快照与当前账本不是历史同期合并。')}
      </p>
      {data.holdings.map((row) => (
        <section key={`${row.symbol}:${row.currency}`}>
          <h4>
            {row.symbol} · {row.currency}
          </h4>
          <NumberGrid
            hidden={hidden}
            value={row}
            fields={[
              ['nominalCost', t('N · 剩余名义成本')],
              ['netPremium', t('P · 已确认净权利金')],
              ['shares', t('Q · 账本股数')],
              ['actualCostPerShare', t('C · 个人成本/股')],
              ['brokerShares', t('券商股票数量')],
              ['brokerCostBasis', t('券商原始成本')],
              ['coveredShares', t('已知短Call覆盖股数')],
              ['otherReservedShares', t('股票出售及其他预留')],
              ['availableShares', t('快照可用覆盖股数')],
              ['shortPutCashObligation', t('已知短Put名义现金义务')],
            ]}
          />
          <p>
            {t('券商成本单位：')}
            {hidden ? '••••' : (row.brokerCostUnit ?? t('未知'))}
            {t('；C=(N−P)/Q，Q=0时不计算，显示最多8位小数。')}
          </p>
          {!hidden && row.delta && <WheelDelta value={row.delta} />}
          {!hidden && row.collateral && (
            <div className="fine-print">
              {row.collateral.sharesIssue && (
                <p>
                  CC · <CollateralIssue reason={row.collateral.sharesIssue} />
                </p>
              )}
              {row.collateral.cashIssue ? (
                <p>
                  CSP · <CollateralIssue reason={row.collateral.cashIssue} />
                </p>
              ) : (
                <>
                  <p>
                    {t(
                      '账户已结算现金扣除其他预留后为 {funds} {currency}。预留 Put 资金前，请先核对已有及挂单义务。',
                      { funds: row.collateral.grossForPuts ?? t('未知'), currency: row.currency },
                    )}
                  </p>
                  <p>
                    {t('本账户全部 Put 义务 {demand}，已扣预留后的可用现金 {available}。', {
                      demand: row.collateral.putDemand ?? t('未知'),
                      available: row.collateral.settledAvailable ?? t('未知'),
                    })}
                  </p>
                </>
              )}
              {row.collateral.sharesIssue || row.collateral.cashIssue ? (
                <p>{t('按持仓口径显示，未核实的挂单和资金须另行复核。')}</p>
              ) : (
                <p>{t('固定快照和本地预留分开核对，审批不自动执行。')}</p>
              )}
            </div>
          )}
          {!hidden && row.missing.length > 0 && (
            <ul className="reasons">
              {row.missing.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
          {!hidden && onResearch && (
            <div className="actions">
              <button
                type="button"
                onClick={() =>
                  onResearch({
                    accountId: data.accountId,
                    snapshotId: data.snapshotId,
                    symbol: row.symbol,
                    kind: 'cc',
                  })
                }
              >
                {t('研究 {symbol} CC滚动', { symbol: row.symbol })}
              </button>
              <button
                type="button"
                onClick={() =>
                  onResearch({
                    accountId: data.accountId,
                    snapshotId: data.snapshotId,
                    symbol: row.symbol,
                    kind: 'csp',
                  })
                }
              >
                {t('研究 {symbol} CSP', { symbol: row.symbol })}
              </button>
              {row.delta &&
                row.delta.legs.length > 0 &&
                row.delta.legs.length <= 1000 &&
                row.delta.issues.every((issue) => issue === 'OBSERVATION') && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!row.delta) return;
                      onResearch({
                        accountId: data.accountId,
                        snapshotId: data.snapshotId,
                        symbol: row.symbol,
                        currency: row.currency,
                        kind: 'wheel',
                        legs: row.delta.legs.map(({ instrumentId, right }) => ({
                          instrumentId,
                          right,
                        })),
                      });
                    }}
                  >
                    {t('试算 {symbol} {currency} 净 Delta', {
                      symbol: row.symbol,
                      currency: row.currency,
                    })}
                  </button>
                )}
            </div>
          )}
        </section>
      ))}
      <h4>{t('短期权与到期日期')}</h4>
      {hidden ? (
        <p>{t('短期权明细已隐藏。')}</p>
      ) : data.shortOptions.length ? (
        <div
          className="table-scroll wheel-options-table"
          role="region"
          aria-label={t('短期权与到期日期表，可左右滚动')}
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th>{t('合约')}</th>
                <th>{t('标的 / 方向')}</th>
                <th>{t('张数 × 乘数')}</th>
                <th>{t('行权价 / 币种')}</th>
                <th>{t('到期日期')}</th>
                <th>{t('缺项')}</th>
              </tr>
            </thead>
            <tbody>
              {data.shortOptions.map((row) => (
                <tr key={row.instrumentId}>
                  <td>{row.symbol ?? row.instrumentId}</td>
                  <td>
                    {row.underlyingSymbol ?? t('未知')} / {row.right ?? t('未知')}
                  </td>
                  <td>
                    {row.contracts ?? t('未知')} × {row.multiplier ?? t('未知')}
                  </td>
                  <td>
                    {row.strike ?? t('未知')} {row.currency ?? t('未知')}
                  </td>
                  <td>{row.expiration ?? t('未知')}</td>
                  <td>{row.missing.join('；') || t('已明确合约字段')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{t('当前返回的持仓中没有已识别短期权；完整性以缺项说明为准。')}</p>
      )}
      {!hidden && data.missing.length > 0 && (
        <ul>
          {data.missing.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      <p className="fine-print">
        {t(
          '到期日不等于指派发生或交割完成，不自动修改账本。现金义务不是CSP可用资金，未计入未提供的费用、缓冲或现金预留。负可用股数表示已知超额覆盖；本简报不授予下单权限。',
        )}
      </p>
    </section>
  );
}
