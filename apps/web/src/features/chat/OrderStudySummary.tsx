import { blockedMeaning } from './study-rules.ts';
import type { ReactNode } from 'react';
import type {
  OrderStudyView,
  OrderStudySpec,
} from '../../../../../packages/contracts/src/order-study.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { ruleLabels } from './OrderStudyForm.tsx';
import { studyDollars } from './order-study-input.ts';

const states = {
  OPEN: '待核对',
  MATCHED: '演练已触发',
  EXPIRED: '演练已过期',
  CANCELLED: '已终止演练',
} as const;
const match = {
  NONE: '未触发',
  COMBO: '多腿净价组合',
  CONDITION: '参考股票触发',
  STOP: '止损限价',
  TAKE_PROFIT: '止盈限价',
} as const;
const reasons = {
  PAPER_NOT_CONFIGURED: '未配置 IBKR PAPER',
  ACCOUNT_NOT_LISTED: '当前账户不在模拟执行白名单',
  NO_CONDITIONAL: '适配器不支持原生条件触发',
  NO_OCO: '适配器不支持券商 OCO 互斥',
  NO_ATOMIC_COMBO: '适配器不支持多腿整体成交',
  NO_APPROVAL_CONTRACT: '无此类订单的审批通道',
} as const;
export function StudyTerms({ spec }: { spec: OrderStudySpec }): ReactNode {
  const t = useI18n();
  const rule = spec.rule;
  const legs = rule.kind === 'COMBO' ? rule.legs : [rule.leg];
  const limit = (side: 'BUY' | 'SELL', price: string): string =>
    (side === 'BUY' ? t('卖价') + ' ≤ ' : t('买价') + ' ≥ ') + price + ' USD';
  return (
    <>
      <p>
        {spec.accountId} · {t(ruleLabels[rule.kind])} · {spec.timeInForce} · {spec.session} ·{' '}
        {t('总费用')} {spec.fees} USD
      </p>
      <p>
        {spec.startsAt} → {spec.expiresAt} · {t('允许的报价时差 / 秒')} {spec.maxAgeSeconds}
      </p>
      <p className="fine-print">{t('含起始时刻，不含截止时刻。总费用只扣一次。')}</p>
      <ul>
        {legs.map((l) => (
          <li key={l.conid}>
            {l.symbol} · {l.conid} ·{' '}
            {l.assetClass === 'OPTION'
              ? l.expiration + ' ' + l.right + ' ' + l.strike + ' × ' + l.multiplier
              : t('股票')}{' '}
            · {l.side} {l.positionEffect} · {spec.units} × {l.ratio} = {spec.units * l.ratio}
            {rule.kind === 'COMBO' && <> · {t(l.side === 'BUY' ? '卖价' : '买价')}</>}
          </li>
        ))}
      </ul>
      {'stop' in rule && (
        <p>
          {t('止损触发价')} · {t('最新价')} {rule.leg.side === 'BUY' ? '≥' : '≤'}{' '}
          {rule.stop.trigger} USD → {t('止损限价')} · {limit(rule.leg.side, rule.stop.limit)}
        </p>
      )}
      {'profit' in rule && (
        <p>
          {t('止盈触发价')} · {t('最新价')} {rule.leg.side === 'BUY' ? '≤' : '≥'}{' '}
          {rule.profit.trigger} USD → {t('止盈限价')} · {limit(rule.leg.side, rule.profit.limit)}
        </p>
      )}
      {rule.kind === 'PRICE_CONDITION' && (
        <p>
          {t('参考股票最新价')} · {rule.reference.symbol} · {rule.reference.conid}{' '}
          {rule.operator === 'GTE' ? '≥' : '≤'} {rule.threshold} USD → {t('触发后限价')} ·{' '}
          {limit(rule.leg.side, rule.limit)}
        </p>
      )}
      {rule.kind === 'COMBO' ? (
        <p>
          {t('每组净额限制 / USD（不含费）')} ·{' '}
          {t(rule.netSide === 'MAX_DEBIT' ? '最多净付' : '最少净收')} {rule.netLimit} USD ×{' '}
          {spec.units}
        </p>
      ) : (
        <p className="fine-print">
          {rule.kind === 'OCO'
            ? t('任一分支触发即停止另一分支，限价未满足也会停止。')
            : t('触发后只核对这批报价。即使未满足限价，演练也会结束。')}
        </p>
      )}
    </>
  );
}

export function StudySummary({ view }: { view: OrderStudyView }): ReactNode {
  const t = useI18n();
  const { record, capability } = view;
  const { spec, last } = record;
  return (
    <>
      <h4>
        {spec.name} · {t(states[view.effectiveState])}
      </h4>
      <div className="notice">
        <strong>{t('券商执行已阻断')} · IBKR PAPER</strong>
        <p>{t(blockedMeaning(spec.rule))}</p>
        <details key={record.id} className="study-restrictions">
          <summary>{t('查看执行限制')}</summary>
          <ul>
            {capability.reasons.map((key) => (
              <li key={key}>{t(reasons[key])}</li>
            ))}
          </ul>
          <p>{t('未验证券商连接。可执行腿数为 0，不拆单、不降级，不会产生后续自动触发。')}</p>
        </details>
      </div>
      <StudyTerms spec={spec} />
      <p className="fine-print">
        {t('版本 {revision} · 已核对 {count} 次', {
          revision: record.revision,
          count: record.observations,
        })}{' '}
        · {view.asOf}
      </p>
      {last && (
        <section className="study-result">
          <strong>
            {t('最近一次核对')} · {t(match[last.match])}
          </strong>
          {last.suppressed && (
            <p>
              {t('本地已停止另一分支')} · {t(match[last.suppressed])}
            </p>
          )}
          {last.limitSatisfied !== null && (
            <p>
              {t(last.limitSatisfied ? '当前报价满足限价' : '当前报价不满足限价')} ·{' '}
              {t('无成交记录')}
            </p>
          )}
          {last.priceNetMinor !== null && last.cashFlowAfterFeesMinor !== null && (
            <>
              <p>
                {t('每单位净支出（负数为净收）')} {studyDollars(last.priceNetMinor)}
              </p>
              <p>
                {t('假设全部成交的扣费后现金流')}{' '}
                <strong>{studyDollars(last.cashFlowAfterFeesMinor)}</strong>
              </p>
              <ul>
                {last.legs.map((l) => (
                  <li key={l.conid}>
                    {l.conid} · {l.side} {l.quantity} @ {l.price} ·{' '}
                    {studyDollars(l.signedAmountMinor)}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p>
            {last.observation.source} ·{' '}
            {t(last.observation.authority === 'SYNTHETIC' ? '合成报价' : '本人提供，未经验证')} ·{' '}
            {last.observation.asOf}
          </p>
          <details>
            <summary>{t('查看整批报价')}</summary>
            <p>
              {last.observation.eventId} · {last.checkedAt}
            </p>
            {last.observation.prices.map((p) => (
              <p key={p.conid}>
                {p.symbol} · {p.conid} · {t('买价')} {p.bid} · {t('卖价')} {p.ask} · {t('最新价')}{' '}
                {p.last}
              </p>
            ))}
          </details>
        </section>
      )}
    </>
  );
}
