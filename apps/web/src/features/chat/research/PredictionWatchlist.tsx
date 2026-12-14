import { useI18n } from '../../../shared/i18n.tsx';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { z } from 'zod';
import {
  PredictionWatchInputSchema,
  WatchlistPageSchema,
  WatchlistRecordSchema,
} from '../../../../../../packages/contracts/src/watchlist.ts';
import { TaskResultSchema } from '../../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../../shared/api.ts';
import { EmptyState, ErrorNotice } from '../../../shared/ui.tsx';
import { predictionWatchResearch } from './watchlist-input.ts';

type Page = z.infer<typeof WatchlistPageSchema>;
export function PredictionWatchlist({
  client,
  scopes,
  onResult,
}: {
  client: ApiClient;
  scopes: string[];
  onResult: (value: TaskResult) => void;
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState<Page | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const value = await client.get(
        `/api/watchlist?limit=20&offset=${offset}`,
        WatchlistPageSchema,
        signal,
      );
      if (!signal?.aborted) setPage(value);
    },
    [client, offset],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch((failure) => {
      if (!controller.signal.aborted) setError(failure);
    });
    return () => controller.abort();
  }, [load]);
  async function add(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError(null);
    try {
      const input = PredictionWatchInputSchema.parse(Object.fromEntries(fields));
      await client.write('/api/watchlist/predictions', input, WatchlistRecordSchema);
      form.reset();
      await load();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function remove(item: z.infer<typeof WatchlistRecordSchema>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await client.write(
        `/api/watchlist/${encodeURIComponent(item.id)}/remove`,
        { revision: item.revision },
        WatchlistRecordSchema,
      );
      await load();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function research(item: z.infer<typeof WatchlistRecordSchema>): Promise<void> {
    if (!item.marketId || !['kalshi', 'polymarket'].includes(item.platform ?? '')) return;
    setBusy(true);
    setError(null);
    try {
      const value = await client.write(
        '/api/tasks/research_prediction',
        { input: predictionWatchResearch(item), allowedScopes: scopes },
        TaskResultSchema,
      );
      onResult(value);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="result-section" aria-label={t('研究收藏')}>
      <header className="section-heading">
        <h3>{t('研究收藏')}</h3>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setError(null);
            void load().catch(setError);
          }}
        >
          {t('刷新收藏')}
        </button>
      </header>
      <p className="fine-print">
        {t('这是私人研究列表。收藏不会执行交易、分配资金或创建策略；重新研究会读取当前来源数据。')}
      </p>
      <form
        onSubmit={(event) => {
          void add(event);
        }}
        className="form-grid"
      >
        <label>
          {t('来源平台')}
          <select name="platform">
            <option value="kalshi">Kalshi</option>
            <option value="polymarket">Polymarket</option>
          </select>
        </label>
        <label>
          {t('市场ID')}
          <input name="marketId" required maxLength={120} />
        </label>
        <label>
          {t('收藏名称')}
          <input name="title" required maxLength={500} />
        </label>
        <button disabled={busy} type="submit">
          {t('保存研究收藏')}
        </button>
      </form>
      <ErrorNotice error={error} />
      {page && !page.items.length && (
        <EmptyState title={t('此页暂无收藏')}>
          {t('可从预测事件卡收藏，或明确填写平台和市场ID。')}
        </EmptyState>
      )}
      <ul>
        {page?.items.map((item) => (
          <li key={item.id}>
            <strong>{item.title}</strong>
            <p>
              {t('{platform} · {id} · 更新{at}', {
                platform: item.platform ?? t('历史来源未明确'),
                id: item.marketId ?? item.symbol ?? t('原始引用'),
                at: item.updatedAt ?? t('未知'),
              })}
            </p>
            <div className="toolbar">
              <button
                type="button"
                disabled={
                  busy ||
                  !scopes.includes('predict') ||
                  !item.marketId ||
                  !['kalshi', 'polymarket'].includes(item.platform ?? '')
                }
                onClick={() => {
                  void research(item);
                }}
              >
                {t('重新研究')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void remove(item);
                }}
              >
                {t('移除收藏')}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {page && (
        <div className="toolbar">
          <button
            type="button"
            disabled={!offset || busy}
            onClick={() => setOffset(Math.max(0, offset - 20))}
          >
            {t('上一页')}
          </button>
          <span>
            {t('{total}条收藏 · 第{page}页', {
              total: page.total,
              page: Math.floor(offset / 20) + 1,
            })}
          </span>
          <button
            type="button"
            disabled={!page.hasMore || busy}
            onClick={() => setOffset(offset + 20)}
          >
            {t('下一页')}
          </button>
        </div>
      )}
    </section>
  );
}
