import { StrictMarketBoundary } from './PredictionEvidence.tsx';
import type { ReactNode } from 'react';
import {
  PredictionSettlementSchema,
  predictionDataUrl,
  impliedPercent,
} from '../../../../../../packages/contracts/src/prediction-rules.ts';
import { useI18n } from '../../../shared/i18n.tsx';
import type { MessageKey } from '../../../shared/messages.ts';
import { documents } from '../../../shared/models.ts';
import './prediction-rules.css';

export function PredictionRules({
  value,
  receivedAt,
}: {
  value: Record<string, unknown>;
  receivedAt: unknown;
}): ReactNode {
  const t = useI18n();
  const unknown = t('未取得');
  const result = PredictionSettlementSchema.safeParse(value.settlement);
  const marketUrl = predictionDataUrl(value);
  if (
    !result.success ||
    !marketUrl ||
    marketUrl !== value.url ||
    result.data.id !== value.id ||
    result.data.platform !== value.platform ||
    (result.data.platform === 'kalshi' && result.data.eventId !== value.eventId)
  )
    return (
      <p className="notice" role="alert">
        {t('结算依据与当前市场不一致或不可读。请重新查询。')}
      </p>
    );
  const s = result.data;
  const series = s.platform === 'kalshi' ? s.series : null;
  const missing =
    s.platform === 'kalshi'
      ? !s.primary || !series?.terms || !series.sources.length
      : !s.description || !s.resolutionSource;
  const field = (key: MessageKey, v: unknown): ReactNode => (
    <div>
      <dt>{t(key)}</dt>
      <dd>{typeof v === 'string' && v.trim() ? v : unknown}</dd>
    </div>
  );
  const link = (key: MessageKey, url: string): ReactNode => (
    <a href={url} rel="noopener noreferrer" target="_blank">
      {t(key)}
    </a>
  );
  const prices = documents(value.outcomes);
  const base = 'https://external-api.kalshi.com/trade-api/v2';
  return (
    <section className="prediction-rules" aria-label={t('平台事实与结算依据')}>
      <h5>{t('平台事实与结算依据')}</h5>
      <div className="prediction-terms">
        <strong>{t('规则原文')}</strong>
        {s.platform === 'kalshi' ? (
          <>
            <p>{s.primary ?? unknown}</p>
            <StrictMarketBoundary value={s.boundary} />
            {s.supplement && (
              <details>
                <summary>{t('补充条款与例外')}</summary>
                <p>{s.supplement}</p>
              </details>
            )}
          </>
        ) : (
          <>
            <p>{s.description?.split(/\r?\n\s*\r?\n/)[0] ?? unknown}</p>
            {s.description && /\r?\n\s*\r?\n/.test(s.description) && (
              <details>
                <summary>{t('展开完整结算规则')}</summary>
                <p>{s.description}</p>
              </details>
            )}
          </>
        )}
        <strong>{t('结算数据来源（平台列示）')}</strong>
        {s.platform === 'polymarket' ? (
          <p>{s.resolutionSource ?? unknown}</p>
        ) : series?.sources.length ? (
          <ul>
            {series.sources.map((source, index) => (
              <li key={index}>
                {source.name}
                {source.url && <> · {source.url}</>}
              </li>
            ))}
          </ul>
        ) : (
          <p>{unknown}</p>
        )}
        <div className="prediction-sources">
          {link('核对市场与规则原文', marketUrl)}
          {series && (
            <>
              {link('查看所属事件', base + '/events/' + encodeURIComponent(series.eventId))}
              {link('查看系列与结算来源', base + '/series/' + encodeURIComponent(series.seriesId))}
              {series.terms && link('平台合约条款（PDF）', series.terms)}
            </>
          )}
        </div>
        {series && series.prohibitions.length > 0 && (
          <details>
            <summary>{t('平台列示的参与限制')}</summary>
            <ul>
              {series.prohibitions.map((text, i) => (
                <li key={i}>{text}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <dl>
        {field('平台原始状态', value.status)}
        {field('获取时间（UTC）', receivedAt)}
        {field('报价时点（UTC）', value.asOf)}
        {field('元数据更新（UTC）', value.metadataUpdatedAt)}
        {field('开始时间（UTC）', s.opensAt)}
        {s.platform === 'kalshi' ? (
          <>
            {field('收盘时间（UTC）', s.closesAt)}
            {field('预计到期（UTC）', s.expectedExpiration)}
            {field('平台最晚到期时间（UTC）', s.latestExpiration)}
            {field('到期时间（UTC）', s.expiration)}
            {field('结算时间（UTC）', s.settledAt)}
            {field('平台结算结果', s.result)}
            {field('每份结算值（USD）', s.settlementValue)}
          </>
        ) : (
          <>
            {field('平台的分组标签', s.groupLabel)}
            {field('平台结束日期（UTC）', s.endsAt)}
            {field('实际关闭（UTC）', s.closedAt)}
            {field('平台报告的裁决状态', s.resolutionStatus)}
          </>
        )}
      </dl>
      <strong>{t('价格隐含比例')}</strong>
      <ul className="prediction-percent">
        {prices.map((outcome, i) => {
          const percent = impliedPercent(outcome.price);
          return (
            <li key={i}>
              {typeof outcome.label === 'string' ? outcome.label : unknown} ·{' '}
              {percent === null ? (
                unknown
              ) : (
                <>
                  <span>{String(outcome.price)} USD ÷ 1 USD × 100% = </span>
                  <b>{percent}%</b>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <p className="fine-print">
        {s.platform === 'kalshi'
          ? t('最近成交价按每份 1 USD 兑付换算。没有成交价的结果不作反推。')
          : t('按平台结果价乘以 100 换算百分数。平台结束日期不一定是观测截止或最终裁决时间。')}
      </p>
      <aside aria-label={t('风险与解读（研究观点）')}>
        <strong>{t('风险与解读（研究观点）')}</strong>
        <ul>
          {missing && <li>{t('缺少部分规则或结算来源，暂不能据此判断结果。')}</li>}
          {(s.platform === 'kalshi' ? !s.result : !s.resolutionStatus) && (
            <li>{t('尚无可核实的最终结果。收盘、预计到期或极端价格都不能证明结算结果。')}</li>
          )}
          {!value.asOf && (
            <li>
              {t(
                '缺少报价时点，无法确认价格是否仍然有效。获取和元数据更新时间均不能代替报价时点。',
              )}
            </li>
          )}
          <li>{t('价格换算不代表真实发生概率或可成交报价。')}</li>
          <li>
            {t('请先核对观测对象、取值方法、日期和例外条款。名称相近的合约可能有不同结算条件。')}
          </li>
        </ul>
      </aside>
    </section>
  );
}
