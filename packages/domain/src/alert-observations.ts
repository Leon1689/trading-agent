import type { AlertInput, AlertSourceData } from './alerts.ts';
interface Failure {
  failure: string;
}
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function instant(value: unknown): number | null {
  if (typeof value !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}
export function stockObservation(
  source: AlertSourceData,
  target: NonNullable<AlertInput['stock']>,
): { price: number; failure: null } | Failure {
  if (!Array.isArray(source.data) || source.data.length !== 1)
    return { failure: 'ALERT_TARGET_MISMATCH' };
  const row = record(source.data[0]);
  if (
    !row ||
    row.symbol !== target.symbol ||
    instant(row.asOf) === null ||
    instant(row.asOf) !== instant(source.asOf)
  )
    return { failure: 'ALERT_TARGET_MISMATCH' };
  if (row.currency !== target.currency) return { failure: 'ALERT_CURRENCY_MISMATCH' };
  const value = row.price;
  if (
    typeof value !== 'number' &&
    (typeof value !== 'string' || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()))
  )
    return { failure: 'ALERT_DATA_MISSING' };
  const price = Number(value);
  return Number.isFinite(price) && price > 0
    ? { price, failure: null }
    : { failure: 'ALERT_DATA_MISSING' };
}
export interface NewsAlertArticle {
  key: string;
  symbol: string;
  title: string;
  url: string;
  publisher: string | null;
  publishedAt: string;
}
/** Counts only explicitly timed articles on the returned page; no inferred publication timezone. */
export function newsObservation(
  source: AlertSourceData,
  target: NonNullable<AlertInput['event']>,
  seen: readonly string[],
  now: number,
): { articles: NewsAlertArticle[]; failure: null } | Failure {
  if (!Array.isArray(source.data) || source.data.length > 100 || source.complete !== true)
    return { failure: 'NEWS_PAGE_UNVERIFIED' };
  const since = instant(target.since);
  if (since === null || since > now) return { failure: 'NEWS_WINDOW_INVALID' };
  const lower = Math.max(since, now - target.lookbackHours * 3600_000);
  const existing = new Set(seen);
  const articles: NewsAlertArticle[] = [];
  for (const raw of source.data) {
    const row = record(raw);
    if (!row || row.symbol !== target.symbol) return { failure: 'ALERT_TARGET_MISMATCH' };
    const published = instant(row.publishedAt);
    if (
      published === null ||
      published > now ||
      (Object.hasOwn(row, 'publishedAtRaw') && instant(row.publishedAtRaw) !== published)
    )
      return { failure: 'NEWS_PUBLICATION_TIME_UNVERIFIED' };
    if (published < lower) continue;
    if (
      typeof row.title !== 'string' ||
      !row.title.trim() ||
      row.title.length > 2000 ||
      typeof row.url !== 'string' ||
      row.url.length > 2048
    )
      return { failure: 'NEWS_ARTICLE_INVALID' };
    let url: URL;
    try {
      url = new URL(row.url);
    } catch {
      return { failure: 'NEWS_ARTICLE_INVALID' };
    }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
      return { failure: 'NEWS_ARTICLE_INVALID' };
    url.hash = '';
    const key = url.href;
    if (existing.has(key)) continue;
    if (target.keyword && !row.title.toLowerCase().includes(target.keyword.toLowerCase())) continue;
    existing.add(key);
    articles.push({
      key,
      symbol: target.symbol,
      title: row.title,
      url: key,
      publisher: typeof row.publisher === 'string' ? row.publisher.slice(0, 300) : null,
      publishedAt: new Date(published).toISOString(),
    });
  }
  return { articles, failure: null };
}
