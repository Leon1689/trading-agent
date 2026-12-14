import type { ReactNode } from 'react';
import { WheelBriefSchema } from '../../../../packages/contracts/src/wheel-brief.ts';
import type { WheelDeltaReport } from '../../../../packages/contracts/src/wheel-delta.ts';
import { useI18n } from './i18n.tsx';
import { NumberGrid } from './valuation.tsx';

export function WheelDelta({ value }: { value: WheelDeltaReport }): ReactNode {
  const t = useI18n();
  const scenario = value.basis === 'SCENARIO';
  const reasons: Record<WheelDeltaReport['issues'][number], string> = {
    SOURCE: t('缺少可信的快照来源或模式。'),
    TIME: t('快照与接收时点无法核对。'),
    INCOMPLETE_POSITIONS: t('持仓完整性或股数未核验。'),
    IDENTITY: t('持仓身份、账户或币种不明确。'),
    CONTRACT: t('请核对有效期、方向、整张数量、乘数和交割物。'),
    OBSERVATION: t('缺少同一时点、同一合约且单位明确的每份 Delta。'),
    SCENARIO: t('每个合约需填写一次方向正确的每份 Delta。'),
  };
  const heading = scenario ? t('假设情景 · 净 Delta') : t('固定快照 · 净 Delta');
  return (
    <section className="wheel-delta" aria-label={heading}>
      <h5>{heading}</h5>
      <NumberGrid
        value={value}
        fields={[
          ['netDelta', t('净 Delta / 等效股数')],
          ['stockShares', t('股票贡献 / 股')],
          ['optionDelta', t('期权贡献 / 等效股数')],
        ]}
      />
      <p className="fine-print">
        {scenario
          ? t('使用本次输入的假设，保留原快照、账本和审批结果。')
          : t('按实际持有股数计算。挂单、预留和拟议合约不改变当前敞口。')}
      </p>
      {value.issues.length > 0 && (
        <ul className="reasons">
          {value.issues.map((code) => (
            <li key={code}>{reasons[code]}</li>
          ))}
        </ul>
      )}
      <details>
        <summary>{t('核对净 Delta 的来源与算式')}</summary>
        <p>
          {value.mode ?? t('未知')} · {value.source ?? t('未知')} · {value.asOf ?? t('未知')}
        </p>
        <p>{t('净 Delta = 股票股数 + 各腿带符号张数 × 已核验乘数 × 每份 Delta 的总和。')}</p>
        <ul>
          {value.legs.map((leg) => (
            <li key={leg.instrumentId}>
              <strong>
                {leg.instrumentId} · {leg.right ?? t('未知')}
              </strong>
              <div>
                {leg.contracts ?? t('未知')} × {leg.multiplier ?? t('未知')} ×{' '}
                {leg.unitDelta ?? t('未知')} = {leg.shareDelta ?? t('未知')}
              </div>
              <small>
                {scenario ? (
                  t('本次情景输入')
                ) : (
                  <>
                    {leg.source ?? t('来源未知')} · {leg.asOf ?? t('时点未知')}
                  </>
                )}
              </small>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

export function AccountWheelFacts({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  if (value == null) return null;
  const parsed = WheelBriefSchema.safeParse(value);
  if (!parsed.success) return <p className="notice">{t('Wheel简报数据无法核验。')}</p>;
  const brief = parsed.data;
  return (
    <section className="result-section" aria-label={t('持仓成本与敞口')}>
      <h4>{t('持仓成本与敞口')}</h4>
      <p>
        {brief.accountId} · {brief.snapshotId} · {brief.asOf ?? t('时点未知')}
      </p>
      <p className="fine-print">
        {t('个人账本版本：')}
        {brief.ledgerRevision ?? t('未知')}{' '}
        {t('· 账本业务时点未知；固定快照与当前账本不是历史同期合并。')}
      </p>
      {brief.holdings.map((row) => (
        <section key={row.symbol + ':' + row.currency}>
          <h5>
            {row.symbol} · {row.currency}
          </h5>
          <NumberGrid
            value={row}
            fields={[
              ['actualCostPerShare', t('C · 个人成本/股')],
              ['nominalCost', t('N · 剩余名义成本')],
              ['netPremium', t('P · 已确认净权利金')],
              ['shares', t('Q · 账本股数')],
              ['brokerCostBasis', t('券商原始成本')],
            ]}
          />
          <p className="fine-print">
            {t('券商成本单位：')}
            {row.brokerCostUnit ?? t('未知')}
            {t('；C=(N−P)/Q，Q=0时不计算，显示最多8位小数。')}
          </p>
          {row.missing.length > 0 && (
            <ul className="reasons">
              {row.missing.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
          {row.delta && <WheelDelta value={row.delta} />}
          {row.deltaScenario && <WheelDelta value={row.deltaScenario} />}
        </section>
      ))}
    </section>
  );
}
