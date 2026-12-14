import { useI18n } from '../../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { localizedDisplay, document, documents } from '../../../shared/models.ts';
type Field = readonly [string, string];
export function Source({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const data = document(value);
  return (
    <p className="fine-print">
      {t('来源：')}
      {localizedDisplay(data.source, t)}
      {t('· 数据时点：')}
      {localizedDisplay(data.asOf, t)}
      {t('· 获取：')}
      {localizedDisplay(data.receivedAt, t)} · {localizedDisplay(data.mode, t)}
      {t('· 完整性：')}
      {localizedDisplay(data.complete, t)}
      {Array.isArray(data.missing) && data.missing.length > 0 && (
        <span>
          {t('· 缺项：')}
          {data.missing.map((item) => localizedDisplay(item, t)).join('、')}
        </span>
      )}
    </p>
  );
}
function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
export function News({ items }: { items: unknown }): ReactNode {
  const t = useI18n();
  return (
    <ul className="research-news">
      {documents(items).map((article, index) => {
        const url = safeUrl(article.url);
        return (
          <li key={index}>
            {url ? (
              <a href={url} target="_blank" rel="noopener noreferrer">
                {localizedDisplay(article.title, t)}
              </a>
            ) : (
              <span>{localizedDisplay(article.title, t)}</span>
            )}
            <small>
              {localizedDisplay(article.source ?? article.publisher, t)} ·{' '}
              {localizedDisplay(article.publishedAt, t)}{' '}
              {article.category
                ? t('· {category}（本地分类，未独立确认）', {
                    category: localizedDisplay(article.category, t),
                  })
                : ''}
            </small>
          </li>
        );
      })}
    </ul>
  );
}
export function Table({ rows, fields }: { rows: unknown; fields: readonly Field[] }): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const data = documents(rows);
  const current = Math.min(page, Math.max(0, Math.ceil(data.length / 30) - 1));
  if (!data.length)
    return <p className="muted">{t('没有返回记录；请结合来源缺项判断是否可用。')}</p>;
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {fields.map(([key, label]) => (
                <th key={key}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.slice(current * 30, (current + 1) * 30).map((row, index) => (
              <tr key={index}>
                {fields.map(([key]) => (
                  <td key={key}>{localizedDisplay(row[key], t)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.length > 30 && (
        <div className="toolbar">
          <button type="button" disabled={!current} onClick={() => setPage(current - 1)}>
            {t('上一页')}
          </button>
          <span>
            {t('{page} / {pages} · {count}条', {
              page: current + 1,
              pages: Math.ceil(data.length / 30),
              count: data.length,
            })}
          </span>
          <button
            type="button"
            disabled={(current + 1) * 30 >= data.length}
            onClick={() => setPage(current + 1)}
          >
            {t('下一页')}
          </button>
        </div>
      )}
    </>
  );
}
