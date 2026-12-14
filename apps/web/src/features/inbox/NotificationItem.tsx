import { PublicAlertDetails } from './PublicAlertDetails.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { newsNotificationArticlesSchema } from '../../../../../packages/contracts/src/alerts.ts';
import type { ReactNode } from 'react';
import { display } from '../../shared/models.ts';

export function NotificationItem({
  item,
  hidden,
  highlightId,
  onRead,
  onReconciliation,
  onRestore,
  remote,
}: {
  remote?: ReactNode;
  item: Readonly<Record<string, unknown>>;
  hidden: boolean;
  highlightId?: string;
  onRead(id: string, revision: number): void;
  onReconciliation?: ((id: string) => void) | undefined;
  onRestore?(id: string, revision: number): void;
}): ReactNode {
  const t = useI18n();
  const id = item.id;
  const revision = item.revision;
  const reportId =
    item.kind === 'RECONCILIATION_CONFLICT' &&
    typeof item.reportId === 'string' &&
    /^[a-zA-Z0-9_-]{1,160}$/.test(item.reportId)
      ? item.reportId
      : null;
  const articles = newsNotificationArticlesSchema.safeParse(item.articles);
  return (
    <article
      id={typeof id === 'string' ? `notification-${id}` : undefined}
      className={`notification ${id === highlightId ? 'search-highlight' : ''}`}
    >
      <div>
        <span className="eyebrow">
          {item.archivedAt ? `${t('已归档')} · ` : ''}
          {item.read === true ? t('已读') : t('未读')} ·{' '}
          {display(item.createdAt ?? item.observedAt)}
        </span>
        {hidden ? (
          <p>{t('通知内容已隐藏')}</p>
        ) : (
          <>
            <h3>{display(item.title)}</h3>
            {item.publicTarget ? (
              <PublicAlertDetails entry={item} notification />
            ) : (
              <p>{display(item.message ?? item.body ?? item.content)}</p>
            )}
            {reportId && onReconciliation && (
              <button type="button" onClick={() => onReconciliation(reportId)}>
                {t('定位冲突报告')}
              </button>
            )}
            {articles.success && articles.data.length > 0 && (
              <ul aria-label={t('新闻原文与发布时间')}>
                {articles.data.map((article) => (
                  <li key={article.url}>
                    <a href={article.url} target="_blank" rel="noopener noreferrer">
                      {article.title}
                    </a>
                    <p className="fine-print">
                      {article.symbol} · {article.publisher ?? t('发布者未知')} ·{' '}
                      {t('发布时间 {at}', { at: article.publishedAt })}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {remote}
          </>
        )}
      </div>
      {!item.archivedAt &&
        item.read !== true &&
        typeof id === 'string' &&
        typeof revision === 'number' && (
          <button type="button" onClick={() => onRead(id, revision)}>
            {t('标记已读')}
          </button>
        )}
      {Boolean(item.archivedAt) &&
        onRestore &&
        typeof id === 'string' &&
        typeof revision === 'number' && (
          <button type="button" onClick={() => onRestore(id, revision)}>
            {t('恢复到收件箱')}
          </button>
        )}
    </article>
  );
}
