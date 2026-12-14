import { z } from 'zod';
import type { ReactNode } from 'react';
import {
  settlementLanguage,
  holdsUntilEarlier,
  usesStationDay,
  StrictBoundarySchema,
  PredictionReplySchema,
  impliedPercent,
  predictionDataUrl,
} from '../../../../../../packages/contracts/src/prediction-rules.ts';
import { useI18n } from '../../../shared/i18n.tsx';

export function StrictMarketBoundary({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const parsed = StrictBoundarySchema.safeParse(value);
  if (!parsed.success) return null;
  const vars = { limit: parsed.data.threshold };
  return (
    <p className="prediction-boundary">
      {parsed.data.operator === 'greater'
        ? t('按规则字段，数值须严格大于 {limit}。恰好等于 {limit} 不满足这个条件。', vars)
        : t('按规则字段，数值须严格小于 {limit}。恰好等于 {limit} 不满足这个条件。', vars)}{' '}
      <span className="fine-print">{t('数值采用原规则单位。边界核对不决定最终观测值。')}</span>
    </p>
  );
}

function invalidDate(answer: string): boolean {
  for (const match of answer.matchAll(/(?:^|[^\d])(\d{4}-\d{2}-\d{2})(?=$|[^\d])/g))
    if (!z.iso.date().safeParse(match[1]).success) return true;
  for (const match of answer.matchAll(
    /(?:^|[^\d])(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日/g,
  )) {
    const [year, month, day] = [match[1] ?? '2000', match[2]!, match[3]!] as const;
    if (
      !z.iso.date().safeParse([year, month.padStart(2, '0'), day.padStart(2, '0')].join('-'))
        .success
    )
      return true;
  }
  return false;
}
export function PredictionEvidence({
  value,
  answer = '',
}: {
  value: unknown;
  answer?: string;
}): ReactNode {
  const t = useI18n();
  const result = PredictionReplySchema.safeParse(value);
  if (!result.success)
    return (
      <p role="alert" className="notice">
        {t('结算依据与当前市场不一致或不可读。请重新查询。')}
      </p>
    );
  const v = result.data;
  const url = predictionDataUrl(v.market);
  const cues = settlementLanguage(v.excerpts?.join('\n') ?? '');
  const hold = v.market.platform === 'kalshi' && v.excerpts?.some(holdsUntilEarlier);
  const localDay =
    v.market.platform === 'polymarket' ? v.excerpts?.find(usesStationDay) : undefined;
  const when = v.platformEndDate;
  const wrongDate =
    localDay &&
    when &&
    answer
      .split(/\r?\n/)
      .some(
        (line) =>
          (line.includes(when.slice(0, 16)) || line.includes(when.slice(11, 16))) &&
          /(?:观测截止|觀測截止|结算时|結算時|observation cut.?off|resolution time)/i.test(line),
      );
  const lines = answer
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 20);
  const repeated = lines.length - new Set(lines).size >= 2;
  const caution =
    (hold &&
      /(?:延长到期日|延長到期日|extend(?:ing|s|ed)? (?:the )?expiration date)/i.test(answer)) ||
    invalidDate(answer) ||
    (!v.quoteAsOf &&
      /(?:报价时[间点]|報價時[間點]|quote (?:time|timestamp))[\s:：*为為是-]{0,18}(?:\d{4}-\d\d-\d\d|\d{1,2}:\d\d)/i.test(
        answer,
      )) ||
    (cues.nonPreliminary &&
      /(?:^|[^非])初步(?:数据|資料|公布值)[^。！？\n]{0,12}(?:重大错误|重大錯誤)|(?:^|[^-\w])preliminary (?:data|publication)[^\n.]{0,30}material error/i.test(
        answer,
      ));
  return (
    <aside className="prediction-receipt" aria-label={t('本轮市场数据核对')}>
      <strong>{t('本轮市场数据核对')}</strong>
      {' · '}
      <a href={url ?? undefined} target="_blank" rel="noopener noreferrer">
        {v.market.platform} / {v.market.id}
      </a>
      {repeated && (
        <p role="alert" className="notice">
          {t('回答有重复段落，请逐项核对未回答的问题。')}
        </p>
      )}
      {caution && (
        <p role="alert" className="notice">
          {t(
            '回答中有无效日期、未核实的报价时间或与规则限定不符的表述。请先核对本轮原文，复制和朗读仍保留模型原话。',
          )}
        </p>
      )}
      {wrongDate && (
        <p role="alert" className="notice">
          {t('模型把平台时间用作观测截止或结算时间的表述需要核对。请以本轮原文为准。')}
        </p>
      )}
      {v.platformEndDate && (
        <p>
          {t('平台结束日期（UTC）')} · {v.platformEndDate}
        </p>
      )}
      {localDay && (
        <>
          <p>
            {t(
              '平台结束日期不能证明观测截止或最终结算时间。观测是否计入要把记录时间换成观测站当地时间，按当地日期判断。',
            )}
          </p>
          <q>{localDay}</q>
        </>
      )}
      {v.groupLabel && (
        <p>
          {t('平台的分组标签')} · {v.groupLabel}
        </p>
      )}
      <StrictMarketBoundary value={v.boundary} />
      {v.market.platform === 'kalshi' && (cues.nonPreliminary || cues.noDataFairPrice) && (
        <>
          <strong>{t('条款用语核对')}</strong>
          {cues.nonPreliminary && (
            <p>
              <q>initial non-preliminary publication</q> ·{' '}
              {t('初次公布的非初步数据。核对重大错误条款时须保留这个限定。')}
            </p>
          )}
          {hold && (
            <p>
              <q>whichever comes first</q> ·{' '}
              {t(
                '到期处理可以暂缓，以不含重大错误的修订公布时点与条款到期日中较早者为限。请按交易所认定和规则原文核对。',
              )}
            </p>
          )}
          {cues.noDataFairPrice && (
            <p>
              <q>last fair price</q> · {t('平台确定的最后公平价格。请核对期间结束仍无数据的前提。')}
            </p>
          )}
        </>
      )}
      {v.excerpts && v.excerpts.length > 0 && (
        <details>
          <summary>{t('与问题相关的规则原文节选')}</summary>
          {v.excerpts.map((q, i) => (
            <p key={i}>
              <q>{q}</q>
            </p>
          ))}
        </details>
      )}
      <p>
        {v.quoteAsOf
          ? t('报价时点（UTC）') + ' · ' + v.quoteAsOf
          : t('报价时间未知。接收和更新时间仅供追溯。')}
      </p>
      {v.prices.length > 0 && (
        <ul>
          {v.prices.map((price, i) => (
            <li key={i}>
              {price.label} ·{' '}
              {price.price === null
                ? t('未取得')
                : price.price + ' USD (' + impliedPercent(price.price) + '%)'}
            </li>
          ))}
        </ul>
      )}
      {!v.sourceHasResult && <p>{t('本轮来源没有提供最终结果，不能根据模型回答推断已结算。')}</p>}
    </aside>
  );
}
