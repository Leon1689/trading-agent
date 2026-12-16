import { ReplyText } from './ReplyText.tsx';
import type { ReactNode } from 'react';
import { inspectRestatement } from '../../../../../packages/contracts/src/response-literals.ts';
import { useI18n } from '../../shared/i18n.tsx';

export function RestatementCheck({
  question,
  answer,
}: {
  question: string;
  answer: string;
}): ReactNode {
  const t = useI18n();
  const result = inspectRestatement(question, answer);
  if (!result) return <ReplyText answer={answer} />;
  return (
    <>
      <section
        role="alert"
        className="notice restatement-warning"
        style={{ overflowWrap: 'anywhere' }}
      >
        <strong>{t('请核对复述与原文')}</strong>
        <ul>
          {result.missing.length > 0 && (
            <li>{t('回答未原样保留 {values}', { values: result.missing.join(' · ') })}</li>
          )}
          {result.paper && <li>{t('未核对到仅限 PAPER 的约束')}</li>}
          {result.live && <li>{t('未核对到禁止 LIVE 的约束')}</li>}
          {result.approval && <li>{t('请核对原文的逐笔人工确认要求')}</li>}
          {result.rating && <li>{t('回答提到了原文未提供的评级')}</li>}
        </ul>
        <p className="fine-print">
          {t('只比对明确的原文字段和部分限制表述。请按上方原文核对，复制和朗读仍使用模型原文。')}
        </p>
      </section>
      <details>
        <summary>{t('查看模型原文')}</summary>
        <p>{answer}</p>
      </details>
    </>
  );
}
