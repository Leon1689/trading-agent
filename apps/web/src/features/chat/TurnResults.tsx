import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ApiClient } from '../../shared/api.ts';
import { TaskCard } from '../../shared/task-cards.tsx';
import type {
  ChatTaskResult,
  ChatTaskUnavailable,
} from '../../../../../packages/contracts/src/chat-task-results.ts';

/** Persisted observations only: opening, paging or reconnecting never re-executes a tool. */
export function TurnResults({
  results,
  unavailable,
  client,
  scopes,
}: {
  results: readonly ChatTaskResult[];
  unavailable: readonly ChatTaskUnavailable[];
  client: ApiClient;
  scopes?: readonly string[];
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const [hidden, setHidden] = useState(false);
  const orderOnly =
    results.length > 0 && results.every(({ result }) => result.task === 'draft_order');
  const lookupOnly =
    orderOnly &&
    results.every(
      ({ result }) => result.task === 'draft_order' && result.data?.activity === 'STATUS',
    );
  const pages = Math.max(1, Math.ceil(results.length / 5));
  const current = Math.min(page, pages - 1);
  if (!results.length && !unavailable.length) return null;
  return (
    <section className="turn-results" aria-label={t('本轮结构化研究结果')}>
      <div className="section-heading">
        <h3>
          {t(orderOnly ? '本轮订单记录 ·' : '本轮研究结果 ·')}
          {results.length}
        </h3>
        <button type="button" onClick={() => setHidden((value) => !value)}>
          {hidden ? t('显示结果内容') : t('隐藏结果内容')}
        </button>
      </div>
      <p className="fine-print">
        {t(
          lookupOnly
            ? '这是当时的查单结果。刷新页面只恢复历史记录，不会重新查询或提交订单。'
            : '这些卡片来自本轮任务实际返回的数据，刷新和重连只回读已保存结果。订单草案仍须到收件箱逐笔人工确认。',
        )}
      </p>
      {!hidden &&
        results
          .slice(current * 5, current * 5 + 5)
          .some(
            ({ result }) =>
              (result.task === 'assess_position' ||
                result.task === 'suggest_cc_roll' ||
                result.task === 'suggest_csp') &&
              !!result.data?.accountWheel,
          ) && (
          <p className="notice">
            {t('个人成本与净 Delta 由程序按账户计算。请以相应快照的结果卡为准，模型文字仅供解释。')}
          </p>
        )}
      {results.slice(current * 5, current * 5 + 5).map((entry) => (
        <TaskCard
          key={entry.callId}
          result={entry.result}
          client={client}
          hidden={hidden}
          scopes={scopes}
        />
      ))}
      {unavailable.map((entry) => (
        <p className="notice" key={entry.callId}>
          {entry.name} · {entry.message} <small>{entry.code}</small>
        </p>
      ))}
      {pages > 1 && (
        <div className="actions" aria-label={t('研究结果分页')}>
          <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>
            {t('上一页结果')}
          </button>
          <span>{t('第 {page} / {pages} 页', { page: current + 1, pages })}</span>
          <button
            type="button"
            disabled={current >= pages - 1}
            onClick={() => setPage(current + 1)}
          >
            {t('下一页结果')}
          </button>
        </div>
      )}
    </section>
  );
}
