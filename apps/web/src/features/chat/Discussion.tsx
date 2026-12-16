import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import type { ChatTaskResult } from '../../../../../packages/contracts/src/chat-task-results.ts';
import { z } from 'zod';
export const ChatModelSchema = z.object({ enabled: z.boolean(), model: z.string().optional() });
export type ChatModel = z.infer<typeof ChatModelSchema>;
export function DiscussionTitle({ model }: { model?: ChatModel }): ReactNode {
  const t = useI18n();
  return (
    <div className="chat-lead">
      <div className="assistant-mark" aria-hidden="true">
        <svg
          viewBox="0 0 40 40"
          width="43"
          height="43"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 31V20M14 31V11M22 31v-9M30 31V15" opacity=".35" />
          <path d="m4 18 10-12 8 10 13-12M25 4h10v10" />
        </svg>
      </div>
      <span className="eyebrow">{t('从一个投资问题开始')}</span>
      <h2 id="conversation-title">{t('今天想研究什么？')}</h2>
      <p>
        {model?.enabled
          ? t('从聊天开始，需要数据时我会查资料、做计算，并附上出处。')
          : t('请从「启动 trading agent」进入 DeepSeek 对话。这里仍可直接使用下方的研究工具。')}
      </p>
    </div>
  );
}
const cards = [
  [
    '财报分析',
    '比较净利润和现金流',
    '帮我查苹果公司（AAPL）最近的年报，分析盈利和经营现金流，给我原始出处。',
    'M4 20V4h11l5 5v11H4Zm11-16v6h5M8 15h8M8 11h3',
  ],
  [
    '公司情报',
    '追踪最新公告',
    '苹果公司（AAPL）最近有哪些重要公告？请列出时间、来源和需要进一步核实的地方。',
    'M3 12h4l3-8 4 16 3-8h4',
  ],
  [
    '期权成本',
    '了解每股成本变化',
    '我想核对股票的实际成本。请解释卖出期权和买入长期期权的现金流如何影响每股成本，先不要查询账户。',
    'M20 13a9 9 0 1 1-9-9v9h9Zm-5-10v6h6a7 7 0 0 0-6-6Z',
  ],
] as const satisfies readonly (readonly [MessageKey, MessageKey, MessageKey, string])[];
export function DiscussionPrompts({
  intro,
  results,
  compose,
  disabled,
}: {
  intro: boolean;
  results: readonly ChatTaskResult[];
  compose: (s: string) => void;
  disabled: boolean;
}): ReactNode {
  const t = useI18n();
  if (intro)
    return (
      <section className="idea-grid" aria-label={t('研究问题起点')}>
        {cards.map(([title, detail, question, path]) => (
          <button
            key={title}
            type="button"
            disabled={disabled}
            onClick={() => compose(t(question))}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={path} />
            </svg>
            <strong>{t(title)}</strong>
            <span>{t(detail)}</span>
          </button>
        ))}
      </section>
    );
  const research = results.findLast((x) => x.result.task === 'research_market')?.result;
  if (research?.task !== 'research_market' || !research.data) return null;
  const next: MessageKey | undefined =
    research.data.filingReport?.companies.length === 1
      ? '这家公司最近有哪些重要公告？请引用原文链接。'
      : research.data.publicEvents?.query.company
        ? '它最近的年报里，现金流能否支撑利润？'
        : undefined;
  return (
    <div className="follow-ups" aria-label={t('继续讨论')}>
      {next && (
        <button type="button" disabled={disabled} onClick={() => compose(t(next))}>
          {t(next)}
        </button>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={() => compose(t('哪些结论还有不确定性？请区分已核实数据和推测。'))}
      >
        {t('核对依据')}
      </button>
    </div>
  );
}
export function ModelLabel({ model }: { model?: ChatModel }): ReactNode {
  const t = useI18n();
  return (
    <span className={'model-label' + (model?.enabled ? ' enabled' : '')}>
      <i aria-hidden="true" />
      {model?.enabled
        ? model.model === 'deepseek-flash'
          ? 'DeepSeek Flash'
          : t('已配置对话模型')
        : t('当前入口未启用模型')}
    </span>
  );
}
export function EvidenceLabel({ results }: { results: readonly ChatTaskResult[] }): ReactNode {
  const t = useI18n();
  const last = results.at(-1)?.result;
  const data = last?.task === 'research_market' ? last.data : null;
  const title = data?.ibkrOptions
    ? t('IBKR 模拟账户期权资料')
    : data?.filingReport?.companies.some((c) => c.mode === 'SYNTHETIC' && c.packet?.selected)
      ? t('已查阅合成财报')
      : data?.filingReport?.companies.some((c) => c.mode === 'SEC_PUBLIC' && c.packet?.selected)
        ? t('已查阅公开财报')
        : data?.publicEvents?.results.some((r) => r.read?.data.rows.length)
          ? t('已查阅公告索引')
          : t('查看本轮工具结果');
  return (
    <>
      <span>{title}</span>{' '}
      {results.some((r) => r.result.status === 'PARTIAL') && (
        <span className="partial-result">{t('部分数据缺失')}</span>
      )}
    </>
  );
}
