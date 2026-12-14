import { useEffect, useState, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  EventFilterSchema,
  PublicEventQuerySchema,
  PublicEventsReportSchema,
} from '../../../../../packages/contracts/src/public-events.ts';
import type {
  PublicEventsReport,
  EventCategory,
} from '../../../../../packages/contracts/src/public-events.ts';
import type { ResearchReference } from '../../../../../packages/contracts/src/research-origin.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { ResearchReferenceDraft } from './research/ResearchStrategyDraft.tsx';
import {
  categories,
  dateFields,
  eventTitle,
  eventTiming,
  publicCards,
  eventReference,
  eventPrompt,
} from './public-event-labels.ts';
import './public-events.css';

type Context = {
  client: ApiClient;
  scopes: readonly string[];
  chatId?: string;
  disabled: boolean;
  onResearch(prompt: string): void;
};
type ReadResult = { report: PublicEventsReport; taskId: string; generatedAt: string };
type Actions = Context & Pick<ReadResult, 'taskId' | 'generatedAt'>;

function Index({ report, actions }: { report: PublicEventsReport; actions?: Actions }): ReactNode {
  const t = useI18n();
  const [category, setCategory] = useState('');
  const [field, setField] = useState('PUBLICATION_OR_ACCEPTANCE');
  const [keyword, setKeyword] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState<ResearchReference | null>(null);
  const [message, setMessage] = useState<MessageKey | ''>('');
  const selection = EventFilterSchema.safeParse({
    keyword: keyword.trim() || undefined,
    from: from || undefined,
    to: to || undefined,
    dateField: field,
  });
  const cards = selection.success ? publicCards(report, category, selection.data) : [];
  const pages = Math.ceil(cards.length / 5);
  function reset(index = 0): void {
    setDraft(null);
    setMessage('');
    setPage(index);
  }
  const query = report.query.filter;
  return (
    <section className="public-index">
      <h4>{t('公开事件索引')}</h4>
      <p className="fine-print">
        {t('美联储仅覆盖所选栏目近期公告。SEC 仅覆盖该公司近期索引中的 8-K 和 8-K/A。')}
      </p>
      {query && (
        <p>
          {[
            query.keyword,
            query.dateField ? t(dateFields[query.dateField]) : '',
            query.from,
            query.to,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <ul>
        {report.results.map(({ category: k, read, issue }) => (
          <li key={k}>
            {t(categories[k])} ·{' '}
            {read ? (
              <>
                {read.data.rows.length} ·{' '}
                <a href={read.data.feed} target="_blank" rel="noopener noreferrer">
                  {t('来源索引')}
                </a>
                {read.data.excluded !== undefined && read.data.excluded > 0 && (
                  <span>{t('本次筛选另排除 {count} 条。', { count: read.data.excluded })}</span>
                )}
                {read.data.skipped > 0 && (
                  <span role="status">
                    {t('有 {count} 条缺失或超出展示上限。', { count: read.data.skipped })}
                  </span>
                )}
              </>
            ) : (
              <span role="status">
                {issue === 'UNVERIFIED'
                  ? t('合成或未核实数据不作为公开来源。')
                  : t('本次未能核实来源。请检查配置、连接或标的。')}
              </span>
            )}
          </li>
        ))}
      </ul>
      <fieldset className="public-filters" onChange={() => reset()}>
        <legend>{t('检索本次结果')}</legend>
        <label>
          {t('标题、代码、条款编号或申报编号')}
          <input
            type="search"
            name="eventKeyword"
            maxLength={120}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
        </label>
        <label>
          {t('线索类型')}
          <select
            name="eventCategory"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">{t('全部栏目')}</option>
            {report.query.categories.map((k) => (
              <option key={k} value={k}>
                {t(categories[k])}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('日期口径')}
          <select name="eventDate" value={field} onChange={(e) => setField(e.target.value)}>
            {Object.entries(dateFields).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('起始日期（含）')}
          <input
            type="date"
            value={from}
            name="eventFrom"
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          {t('结束日期（含）')}
          <input type="date" value={to} name="eventTo" onChange={(e) => setTo(e.target.value)} />
        </label>
      </fieldset>
      <p className="fine-print">
        {t('已按发布时间或受理时间从新到旧排序。带时刻的日期按 UTC 筛选，仅日期的字段保持原样。')}{' '}
        {t('属性未知的记录不参与对应的日期筛选。')}
      </p>
      {!selection.success ? (
        <p role="alert">{t('请核对检索条件和日期顺序。')}</p>
      ) : !cards.length ? (
        <p role="status">{t('本次索引中没有匹配记录。')}</p>
      ) : (
        <div className="public-pager">
          <button type="button" disabled={page === 0} onClick={() => reset(page - 1)}>
            {t('前一页')}
          </button>
          <span role="status">
            {t('共 {count} 条 · 第 {page} 页，共 {pages} 页', {
              count: cards.length,
              page: page + 1,
              pages,
            })}
          </span>
          <button type="button" disabled={page + 1 >= pages} onClick={() => reset(page + 1)}>
            {t('后一页')}
          </button>
        </div>
      )}
      {message && <p role="status">{t(message)}</p>}
      <div className="opportunity-grid">
        {cards.slice(5 * page, 5 * page + 5).map((card) => {
          const row = card.row;
          const ref = actions ? eventReference(card, t, actions.taskId, actions.generatedAt) : null;
          return (
            <article key={row.sourceId} className="public-event">
              <p className="fine-print">
                {t(categories[row.category])} ·{' '}
                {card.provider === 'sec' ? 'SEC' : 'Federal Reserve'}
              </p>
              <h5>{eventTitle(row, t)}</h5>
              {row.category === 'COMPANY' && (
                <>
                  <p>{row.sourceId}</p>
                  {row.items.length > 0 && (
                    <p className="fine-print">
                      {t('条目提示来自表格说明，具体内容以原申报为准。')}{' '}
                      <a
                        target="_blank"
                        rel="noopener noreferrer"
                        href="https://www.sec.gov/files/form8-k.pdf"
                      >
                        {t('核对 8-K 条目说明')}
                      </a>
                    </p>
                  )}
                </>
              )}
              <ul>
                {eventTiming(card, t).map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              <a target="_blank" rel="noopener noreferrer" href={row.url}>
                {row.category === 'COMPANY' ? t('查看申报原文') : t('查看发布原文')}
              </a>
              {actions && ref && (
                <div className="public-actions">
                  <button
                    type="button"
                    disabled={actions.disabled}
                    onClick={() => {
                      setDraft(null);
                      actions.onResearch(eventPrompt(ref, t));
                      setMessage('出处已加入问题草稿；请核对后点击发送。');
                    }}
                  >
                    {t('核对来源并研究')}
                  </button>
                  <button
                    type="button"
                    disabled={actions.disabled}
                    onClick={() => {
                      setDraft(ref);
                      setMessage('已选择此来源，请补充假设与触发条件；不会自动保存或运行。');
                    }}
                  >
                    {t('引用到策略草案')}
                  </button>
                </div>
              )}
              {actions && draft && draft.sourceId === row.sourceId && (
                <ResearchReferenceDraft
                  key={draft.sourceId}
                  reference={draft}
                  client={actions.client}
                  scopes={actions.scopes}
                  chatId={actions.chatId}
                />
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
export function PublicEventResults({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const parsed = PublicEventsReportSchema.safeParse(value);
  return parsed.success ? (
    <Index report={parsed.data} />
  ) : (
    <p role="alert">{t('本次来源与选择不一致，已停止显示。')}</p>
  );
}
export function PublicEvents(props: Context): ReactNode {
  const t = useI18n();
  const allowed = props.scopes.includes('market');
  const [feeds, setFeeds] = useState<EventCategory[]>(['MACRO', 'INDUSTRY']);
  const [symbol, setSymbol] = useState('');
  const [cik, setCik] = useState('');
  const [result, setResult] = useState<ReadResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<MessageKey | ''>('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const reset = (): void => {
    active.current?.abort();
    active.current = null;
    setResult(null);
    setBusy(false);
    setError(null);
    setMessage('');
  };
  async function read(): Promise<void> {
    if (!allowed || props.disabled || active.current) return;
    reset();
    const query = PublicEventQuerySchema.safeParse({
      categories: feeds,
      ...(feeds.includes('COMPANY')
        ? { company: { symbol: symbol.trim().toUpperCase(), cik: cik.trim() } }
        : {}),
    });
    if (!query.success) {
      setMessage('请至少选择一个栏目。公司事件需要股票代码和与之匹配的十位 CIK。');
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const value = await props.client.write(
        '/api/tasks/research_market',
        {
          input: {
            question: t('请核对公开事件的标的、来源、发生日期、发布时间和修订记录。'),
            publicEvents: query.data,
          },
          allowedScopes: ['market'],
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted || active.current !== controller) return;
      const report =
        value.task === 'research_market' && value.status !== 'BLOCKED'
          ? value.data?.publicEvents
          : null;
      if (!report || JSON.stringify(report.query) !== JSON.stringify(query.data)) {
        setMessage('本次来源与选择不一致，已停止显示。');
        return;
      }
      setResult({ report, taskId: value.taskId, generatedAt: value.generatedAt });
    } catch (e) {
      if (!controller.signal.aborted) setError(e);
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <div className="public-workspace">
      <fieldset disabled={!allowed || props.disabled || busy} className="public-filters">
        <legend>{t('选择来源')}</legend>
        {(Object.keys(categories) as EventCategory[]).map((k) => (
          <label key={k} className="public-toggle">
            <input
              type="checkbox"
              name="eventFeed"
              value={k}
              checked={feeds.includes(k)}
              onChange={(e) => {
                reset();
                setFeeds(e.target.checked ? [...feeds, k] : feeds.filter((s) => s !== k));
              }}
            />
            {t(categories[k])}
          </label>
        ))}
        {feeds.includes('COMPANY') && (
          <>
            <label>
              {t('公司股票代码')}
              <input
                name="eventSymbol"
                maxLength={24}
                value={symbol}
                onChange={(e) => {
                  reset();
                  setSymbol(e.target.value);
                }}
              />
            </label>
            <label>
              {t('十位 CIK')}
              <input
                name="eventCik"
                inputMode="numeric"
                maxLength={10}
                value={cik}
                onChange={(e) => {
                  reset();
                  setCik(e.target.value);
                }}
              />
            </label>
          </>
        )}
      </fieldset>
      <button
        type="button"
        className="primary"
        disabled={!allowed || props.disabled || busy}
        onClick={() => void read()}
      >
        {busy ? t('正在读取来源…') : t('读取公开事件')}
      </button>
      {busy && (
        <button type="button" onClick={reset}>
          {t('取消本次读取')}
        </button>
      )}
      {message && <p role="alert">{t(message)}</p>}
      <ErrorNotice error={error} />
      {allowed && result && (
        <Index key={result.taskId} report={result.report} actions={{ ...props, ...result }} />
      )}
    </div>
  );
}
