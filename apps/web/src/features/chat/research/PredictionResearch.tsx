import { PredictionRules } from './PredictionRules.tsx';
import { useI18n } from '../../../shared/i18n.tsx';
import { usePredictionNavigation } from './prediction-navigation-context.ts';
import { predictionReference, filterPredictionEvents } from './prediction-context.ts';
import { PredictionActivity } from './PredictionActivity.tsx';
import { PredictionPriceAlert } from '../../inbox/PredictionPriceAlert.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ApiClient } from '../../../shared/api.ts';
import { document, documents, localizedDisplay } from '../../../shared/models.ts';
import { NumberGrid } from '../../../shared/valuation.tsx';
import { PredictionWatchButton } from './PredictionWatchButton.tsx';
import { predictionDepth, predictionSourceUrl } from './prediction-view.ts';
import type { PredictionBookView } from './prediction-view.ts';

function DepthSide({
  title,
  rows,
}: {
  title: string;
  rows: PredictionBookView['bids'];
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const start = page * 10;
  return (
    <section className="result-section">
      <h5>{t('{title} · {count}档', { title, count: rows.length })}</h5>
      {rows.length === 0 ? (
        <p>{t('来源未返回这一侧挂单；不能据此推断可成交价格。')}</p>
      ) : (
        <>
          <div
            className="table-scroll prediction-depth-table"
            tabIndex={0}
            role="region"
            aria-label={t('{title}价格与数量，可左右滚动', { title })}
          >
            <table>
              <thead>
                <tr>
                  <th>{t('价格 · USD/份')}</th>
                  <th>{t('数量 · 份')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(start, start + 10).map((row) => (
                  <tr key={row.price}>
                    <td>{row.price}</td>
                    <td>{row.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 10 && (
            <div className="actions">
              <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
                {t('{title}上一页', { title })}
              </button>
              <span>
                {start + 1}–{Math.min(start + 10, rows.length)} / {rows.length}
              </span>
              <button
                type="button"
                disabled={start + 10 >= rows.length}
                onClick={() => setPage(page + 1)}
              >
                {t('{title}下一页', { title })}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function PredictionDepth({
  value,
  marketId,
  outcomeIndex,
  outcomeLabel,
}: {
  value: unknown;
  marketId: unknown;
  outcomeIndex?: unknown;
  outcomeLabel?: unknown;
}): ReactNode {
  const t = useI18n();
  const envelope = document(value);
  const view = predictionDepth(envelope.data, marketId);
  if (
    view.status !== 'available' ||
    (outcomeIndex !== undefined &&
      outcomeIndex !== null &&
      view.book.outcomeIndex !== outcomeIndex) ||
    (outcomeLabel !== undefined && outcomeLabel !== null && view.book.outcome !== outcomeLabel)
  )
    return (
      <p className="notice">
        {view.status !== 'missing'
          ? t('盘口格式或事件身份不匹配，不能展示为可用深度。')
          : t('尚无该结果的盘口数据；请明确事件和结果后重新研究。')}
      </p>
    );
  const book = view.book;
  return (
    <section
      className="prediction-depth"
      aria-label={t('{outcome}价格阶梯', { outcome: book.outcome })}
    >
      <h4>{t('{outcome} · 价格阶梯', { outcome: book.outcome })}</h4>
      <p className="muted">
        {t('来源 {source} · {mode} · 源时点 {at} · 获取 {received}', {
          source: localizedDisplay(envelope.source, t),
          mode: localizedDisplay(envelope.mode, t),
          at: localizedDisplay(book.asOf, t),
          received: localizedDisplay(envelope.receivedAt, t),
        })}
      </p>
      <NumberGrid
        value={book}
        fields={[
          ['bestBid', t('最佳买价 · USD/份')],
          ['bestAsk', t('最佳卖价 · USD/份')],
          ['spread', t('价差 · USD/份')],
        ]}
      />
      <p>
        {book.askBasis === 'BINARY_COMPLEMENT_OF_OPPOSITE_BID'
          ? t('卖价由相反二元结果的买价按 1 − 价格换算，并非独立卖单报价。')
          : t('卖价来自该结果的独立卖单盘口。')}
      </p>
      <section className="result-section" aria-label={t('本次盘口流动性')}>
        <h5>{t('本次返回的挂单汇总')}</h5>
        <p>
          {book.requestedDepth != null
            ? t('每侧最多请求 {depth} 档；汇总只包含本次实际返回的档位。', {
                depth: book.requestedDepth,
              })
            : t('未记录档位请求上限；汇总只包含本次实际返回的档位。')}
        </p>
        {book.liquidity ? (
          <div
            className="table-scroll prediction-depth-table"
            tabIndex={0}
            role="region"
            aria-label={t('盘口汇总，可左右滚动')}
          >
            <table>
              <thead>
                <tr>
                  <th>{t('方向')}</th>
                  <th>{t('返回档位')}</th>
                  <th>{t('挂单数量合计 · 份')}</th>
                  <th>{t('逐档价格×数量合计 · USD')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{t('买盘')}</td>
                  <td>{book.bids.length}</td>
                  <td>{book.liquidity.bids.quantity}</td>
                  <td>{book.liquidity.bids.notional}</td>
                </tr>
                <tr>
                  <td>{t('卖盘')}</td>
                  <td>{book.asks.length}</td>
                  <td>{book.liquidity.asks.quantity}</td>
                  <td>{book.liquidity.asks.notional}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <p>{t('这份历史盘口未记录流动性汇总；不自动补算或重新查询。')}</p>
        )}
        <NumberGrid
          value={book}
          fields={[
            ['minOrderSize', t('来源最小订单量 · 份')],
            ['tickSize', t('来源价格最小变动 · USD/份')],
          ]}
        />
        <p className="fine-print">
          {t(
            '汇总覆盖本次盘口的全部返回档位，不受表格分页影响；不代表整个市场。它不是成交额、成交承诺或可立即成交量，费用未计入。空侧只表示此次没有返回挂单；缺失时点和交易规格保持未知。',
          )}
        </p>
      </section>
      <DepthSide key={`${marketId}-${book.outcomeIndex}-bids`} title={t('买盘')} rows={book.bids} />
      <DepthSide key={`${marketId}-${book.outcomeIndex}-asks`} title={t('卖盘')} rows={book.asks} />
      <p className="fine-print">
        {t(
          '每份二元结果兑付基准为 1 USD；价格不是客观概率。历史盘口不保证可成交，费用未计入。缺失源时点不能视为实时。',
        )}
      </p>
      {book.missing.length > 0 && (
        <p className="muted">
          {t('盘口缺项：')}
          {book.missing.join(' · ')}
        </p>
      )}
    </section>
  );
}

function PredictionEvent({
  value,
  client,
  receivedAt,
}: {
  value: unknown;
  client?: ApiClient;
  receivedAt?: unknown;
}): ReactNode {
  const t = useI18n();
  const item = document(value);
  const navigation = usePredictionNavigation();
  const url = predictionSourceUrl(item.url, item.platform);
  return (
    <article className="security-card">
      <h5>{localizedDisplay(item.title ?? item.question ?? item.id, t)}</h5>
      <p className="muted">
        {t('平台 {platform} · 事件ID {id}', {
          platform: localizedDisplay(item.platform, t),
          id: localizedDisplay(item.id, t),
        })}
      </p>
      {item.settlement !== undefined ? (
        <PredictionRules value={item} receivedAt={receivedAt} />
      ) : (
        <>
          <p>{localizedDisplay(item.rules ?? item.description, t)}</p>
          <p className="muted">
            {t('报价时点 {at} · 元数据更新 {updated} · 预计关闭 {closes}', {
              at: localizedDisplay(item.asOf, t),
              updated: localizedDisplay(item.metadataUpdatedAt, t),
              closes: localizedDisplay(item.closesAt, t),
            })}
          </p>
          {url && (
            <a href={url} target="_blank" rel="noopener noreferrer">
              {t('查看原始事件来源')}
            </a>
          )}
        </>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t('结果')}</th>
              <th>{t('来源报告价格')}</th>
              <th>{t('买价')}</th>
              <th>{t('卖价')}</th>
              {navigation && <th>{t('结果研究')}</th>}
            </tr>
          </thead>
          <tbody>
            {documents(item.outcomes).map((outcome, index) => (
              <tr key={index}>
                <td>{localizedDisplay(outcome.label, t)}</td>
                <td>{localizedDisplay(outcome.price, t)}</td>
                <td>{localizedDisplay(outcome.bid, t)}</td>
                <td>{localizedDisplay(outcome.ask, t)}</td>
                {navigation && (
                  <td>
                    <button
                      type="button"
                      disabled={!navigation.allowed || !predictionReference(item, index)}
                      onClick={() => {
                        const reference = predictionReference(item, index);
                        if (reference) navigation.open(reference);
                      }}
                    >
                      {t('研究结果 {index}：{label}', {
                        index: index + 1,
                        label: localizedDisplay(outcome.label, t),
                      })}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fine-print">
        {t('单位：每1 USD二元结果兑付的 USD 价格。价格不等于客观概率；缺失报价保持未知。')}
      </p>
      <NumberGrid
        value={item}
        fields={[
          ['volume', t('来源报告总成交量')],
          ['volume24h', t('来源报告24小时成交量')],
        ]}
      />
      {client && (
        <PredictionPriceAlert
          key={`${String(item.platform)}:${String(item.id)}`}
          client={client}
          value={item}
        />
      )}
      {client && (
        <PredictionWatchButton
          client={client}
          value={{ platform: item.platform, marketId: item.id, title: item.title ?? item.question }}
        />
      )}
    </article>
  );
}

export function PredictionResearch({
  data,
  client,
}: {
  data: Record<string, unknown>;
  client?: ApiClient;
}): ReactNode {
  const t = useI18n();
  const [query, setQuery] = useState('');
  return (
    <>
      <p>{localizedDisplay(data.question, t)}</p>
      {documents(data.markets).length > 0 && (
        <>
          <label>
            {t('检索本次返回的预测事件')}
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              maxLength={200}
            />
          </label>
          <p className="fine-print">
            {t(
              '按平台、事件ID、标题或结果筛选本次已获取记录；不是全市场搜索，不同来源同名事件分别保留。详细研究请点击指定结果。',
            )}
          </p>
        </>
      )}
      {documents(data.markets).map((group, groupIndex) => {
        const provider = document(group.result);
        return (
          <section key={groupIndex}>
            <h4>
              {localizedDisplay(group.platform, t)} · {localizedDisplay(provider.asOf, t)}
            </h4>
            <p className="muted">
              {t('来源 {source} · {mode} · 获取 {received}', {
                source: localizedDisplay(provider.source, t),
                mode: localizedDisplay(provider.mode, t),
                received: localizedDisplay(provider.receivedAt, t),
              })}
            </p>
            <PredictionActivity
              key={`${String(group.platform)}:${String(provider.receivedAt)}`}
              value={provider.activityBoard}
            />
            <p role="status">
              {t('本组匹配 {matched} / {total} 条来源记录', {
                matched: filterPredictionEvents(documents(provider.data), query).length,
                total: documents(provider.data).length,
              })}
            </p>
            {filterPredictionEvents(documents(provider.data), query).map((item, index) => (
              <PredictionEvent
                key={index}
                value={{ ...item, platform: item.platform ?? group.platform }}
                client={client}
              />
            ))}
          </section>
        );
      })}
      {documents(data.events).map((item, index) => {
        const provider = document(item.detail);
        const detail = documents(provider.data)[0] ?? document(provider.data);
        const sourceMismatch =
          (provider.source === 'kalshi' || provider.source === 'polymarket') &&
          provider.source !== item.platform;
        if (
          (Array.isArray(provider.data) && provider.data.length !== 1) ||
          sourceMismatch ||
          (detail.id !== undefined && detail.id !== item.id) ||
          (detail.platform !== undefined && detail.platform !== item.platform) ||
          (detail.settlement !== undefined &&
            (detail.id !== item.id || detail.platform !== item.platform))
        )
          return (
            <p className="notice" key={index} role="alert">
              {t('结算依据与当前市场不一致或不可读。请重新查询。')}
            </p>
          );
        return (
          <section key={index}>
            <h4>
              {localizedDisplay(item.platform, t)} · {localizedDisplay(item.id, t)}
            </h4>
            <PredictionEvent
              value={{
                ...detail,
                platform: detail.platform ?? item.platform,
                id: detail.id ?? item.id,
              }}
              receivedAt={provider.receivedAt}
              client={client}
            />
            {(item.outcomeIndex != null || item.orderbook != null) && (
              <PredictionDepth
                value={item.orderbook}
                marketId={item.id}
                outcomeIndex={item.outcomeIndex}
                outcomeLabel={item.outcomeLabel}
              />
            )}
          </section>
        );
      })}
      <p className="fine-print">{t('仅研究；收藏、对话和观点不会下注或签署钱包交易。')}</p>
    </>
  );
}
