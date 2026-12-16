import { ReplyText } from './ReplyText.tsx';
import { RestatementCheck } from './RestatementCheck.tsx';
import { filingCalculations } from '../../../../../packages/contracts/src/filings.ts';
import { memo } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import { filingLabels } from './research/filing-labels.ts';
import { inspectFilingReply } from './filing-reply.ts';

export const FilingReply = memo(function FilingReply({
  question,
  previousQuestion,
  answer,
}: {
  question: string;
  previousQuestion?: string;
  answer: string;
}): ReactNode {
  const t = useI18n();
  const check = inspectFilingReply(question, answer, previousQuestion);
  if (!check) return <RestatementCheck question={question} answer={answer} />;
  const { reference, conflicts } = check;
  const mismatch = conflicts.length > 0;
  return (
    <>
      {mismatch && (
        <section role="alert" className="notice filing-discrepancy">
          <strong>
            {check.previous ? t('引用与上一轮财报附件不符') : t('引用与本轮财报附件不符')}
          </strong>
          {conflicts.map((c) => (
            <p key={[c.symbol, c.id, c.stated].join('/')}>
              <b>{c.symbol}</b> · {t(filingLabels[c.id])} ({c.id})<br />
              {c.formula
                ? t('回答中的公式为 {value}，程序计算式为 {expected}。', {
                    value: c.stated,
                    expected: c.attached ?? '',
                  })
                : t('回答写为 {value}，附件为 {expected}。', {
                    value: c.stated,
                    expected: c.attached ?? t('缺项，无法引用'),
                  })}
              {c.other.length > 0 && (
                <> {t('附件中该比值属于 {issuers}。', { issuers: c.other.join(' / ') })}</>
              )}
            </p>
          ))}
          <p className="fine-print">{t('复制和朗读使用模型原文，包含上述冲突。')}</p>
        </section>
      )}
      {mismatch ? (
        <details>
          <summary>{t('查看模型原文')}</summary>
          <p>{answer}</p>
        </details>
      ) : (
        <ReplyText answer={answer} />
      )}
      <details className="review-attachment filing-reference">
        <summary>
          {check.previous ? t('按公司核对上一轮财报附件') : t('按公司核对本轮财报附件')}
        </summary>
        <p className="fine-print">
          {t(
            '核对仅限可明确归属公司和指标的六位小数与部分明确列出的计算式。未核实整篇回答或重新查询来源。',
          )}
        </p>
        <p>
          {reference.from} – {reference.to} · {reference.period} · {reference.currency}
        </p>
        <details className="filing-equations">
          <summary>{t('本程序的财报计算式')}</summary>
          {Object.entries(filingCalculations).map(([name, value]) => (
            <p key={name}>
              {name} = {value}
            </p>
          ))}
        </details>
        {reference.facts.map((r) => (
          <div key={r.cik}>
            <p>
              <b>{r.symbol}</b> · {r.accession ?? t('缺项，无法引用')} · {r.source}
            </p>
            {r.hypotheticalMarketCap && (
              <p>
                {t('情景总市值')} {r.hypotheticalMarketCap.marketCap}{' '}
                {r.hypotheticalMarketCap.currency} · {r.hypotheticalMarketCap.asOf}
              </p>
            )}
            {r.ratios.map(([id, value]) => (
              <p key={id}>
                {t(filingLabels[id])} · {value ?? t('缺项，无法引用')}
              </p>
            ))}
          </div>
        ))}
      </details>
    </>
  );
});
