import { DailyData } from './DailyData.tsx';
import { PublicEvents } from './PublicEvents.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { ResearchReferenceDraft } from './research/ResearchStrategyDraft.tsx';
import { opportunityCards, opportunityInput, opportunityPrompt } from './opportunity-cards.ts';
import type { OpportunityCard, OpportunityKind } from './opportunity-cards.ts';
const names: Record<OpportunityKind, MessageKey> = {
  news: '市场事件',
  active: '活跃榜',
  gainers: '涨幅榜',
  losers: '跌幅榜',
};
export function OpportunityCardView({
  card,
  disabled,
  onResearch,
  onStrategy,
}: {
  card: OpportunityCard;
  disabled: boolean;
  onResearch(): void;
  onStrategy(): void;
}): ReactNode {
  const t = useI18n();
  const source = card.reference;
  return (
    <article className="panel" aria-label={card.title}>
      <h4>{card.title}</h4>
      <p>
        {t('标的：')}
        {card.symbol ?? t('来源未提供明确标的')}
      </p>
      <p>
        {t(names[card.kind])}
        {t('· 来源：')}
        {source.provider ?? t('未知')}
        {card.publisher ? t(' · 发布者：{publisher}', { publisher: card.publisher }) : ''}
      </p>
      <p className="fine-print">
        {t('发布：')}
        {source.publishedAt ?? t('未提供')}
        {t('· 数据时点：')}
        {source.asOf ?? t('未提供')}
        {t('· 获取：')}
        {source.receivedAt ?? t('未提供')}
      </p>
      <p className="fine-print">
        {t('数据源延迟：未确认，不保证实时。')}
        {card.publicationAgeMinutes !== null
          ? t('发表至获取间隔 {minutes} 分钟；这不等于数据源延迟。', {
              minutes: card.publicationAgeMinutes,
            })
          : t('发布时间缺少明确时区或无法比较，未计算时间间隔。')}
      </p>
      {card.mode && (
        <p className="fine-print">
          {t('来源模式：')}
          {card.mode}
        </p>
      )}
      {card.missing.length > 0 && (
        <p className="fine-print">
          {t('来源缺项：')}
          {card.missing.join('、')}
        </p>
      )}
      {source.url ? (
        <a href={source.url} target="_blank" rel="noopener noreferrer">
          {t('查看原始来源')}
        </a>
      ) : (
        <p className="fine-print">{t('没有可用的原文链接')}</p>
      )}
      <div className="actions">
        <button disabled={disabled} onClick={onResearch}>
          {t('带着出处继续研究')}
        </button>
        <button disabled={disabled} onClick={onStrategy}>
          {t('从此线索制定策略')}
        </button>
      </div>
    </article>
  );
}
export function MarketOpportunities({
  client,
  scopes,
  chatId,
  disabled,
  onResearch,
}: {
  client: ApiClient;
  scopes: readonly string[];
  chatId?: string;
  disabled: boolean;
  onResearch(prompt: string): void;
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<OpportunityKind | 'public' | 'stock-board'>('news');
  const [result, setResult] = useState<TaskResult | null>(null);
  const [resultKind, setResultKind] = useState<OpportunityKind>('news');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<OpportunityCard | null>(null);
  const [message, setMessage] = useState<MessageKey | ''>('');
  const request = useRef<AbortController | null>(null);
  const allowed = scopes.includes('market');
  const scopeKey = [...scopes].sort().join(',');
  useEffect(() => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setResult(null);
    setSelected(null);
    setMessage('');
    setError(null);
    return () => request.current?.abort();
  }, [allowed, chatId]);
  useEffect(() => {
    setSelected(null);
  }, [scopeKey]);
  function invalidate(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setResult(null);
    setSelected(null);
    setMessage('');
    setError(null);
  }
  async function load(): Promise<void> {
    if (!allowed || busy || disabled || kind === 'public' || kind === 'stock-board') return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setResult(null);
    setSelected(null);
    setMessage('');
    try {
      const value = await client.write(
        '/api/tasks/research_market',
        { input: opportunityInput(kind, t), allowedScopes: ['market'] },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted && request.current === controller) {
        setResult(value);
        setResultKind(kind);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (request.current === controller) {
        setBusy(false);
        request.current = null;
      }
    }
  }
  const cards = result ? opportunityCards(result, resultKind) : [];
  return (
    <section className="panel opportunity-workspace" aria-label={t('市场事件与机会线索')}>
      <h3>{t('市场事件与机会线索')}</h3>
      <p>{t('从事件与榜单开始研究。来源排序不是盈利预测，也不授予交易权限。')}</p>
      <button
        type="button"
        data-feature-target="opportunities"
        aria-expanded={open}
        onClick={() => {
          invalidate();
          setOpen((value) => !value);
        }}
      >
        {open ? t('收起市场线索') : t('查看市场事件与机会卡')}
      </button>
      {open && (
        <>
          {!allowed && <p role="status">{t('请在本轮权限中单独允许“市场数据”，再明确读取。')}</p>}
          <label>
            {t('线索类型')}
            <select
              value={kind}
              disabled={busy || disabled}
              onChange={(event) => {
                invalidate();
                setKind(event.target.value as OpportunityKind | 'public' | 'stock-board');
              }}
            >
              {Object.entries(names).map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
              <option value="public">{t('公开事件索引')}</option>
              <option value="stock-board">{t('上市股票盘后榜单')}</option>
            </select>
          </label>
          {kind === 'stock-board' ? (
            <DailyData
              key={JSON.stringify([chatId, scopeKey])}
              allowed={allowed}
              disabled={disabled}
              client={client}
              ranks
            />
          ) : kind === 'public' ? (
            <PublicEvents
              key={JSON.stringify([chatId, scopeKey])}
              client={client}
              scopes={scopes}
              chatId={chatId}
              disabled={disabled}
              onResearch={onResearch}
            />
          ) : (
            <>
              <button
                disabled={!allowed || busy || disabled}
                onClick={() => {
                  void load();
                }}
              >
                {busy ? t('正在读取来源…') : t('读取最新可用线索')}
              </button>
              {busy && <button onClick={invalidate}>{t('取消本次读取')}</button>}
              <ErrorNotice error={error} />
              {message && <p role="status">{t(message)}</p>}
              {allowed && result && (
                <>
                  <p>
                    {t('本次研究任务：')}
                    {result.generatedAt}
                    {t('· 来源内容保持原时点；没有自动补充或推断即时价格。')}
                  </p>
                  {!cards.length && (
                    <p role="status">
                      {t(
                        '本次没有可展示的事件或榜单记录。请检查来源配置与以下缺项，不使用示例数据填充。',
                      )}
                    </p>
                  )}
                  {result.missing.length > 0 && (
                    <ul>
                      {result.missing.map((item, index) => (
                        <li key={index}>
                          {item.field.endsWith('source_timestamp_or_feed_delay_not_guaranteed')
                            ? t('来源未确认数据时点或延迟。')
                            : item.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="opportunity-grid">
                    {cards.map((card) => (
                      <OpportunityCardView
                        key={card.id}
                        card={card}
                        disabled={disabled}
                        onResearch={() => {
                          onResearch(opportunityPrompt(card, t));
                          setMessage('出处已加入问题草稿；请核对后点击发送。');
                        }}
                        onStrategy={() => {
                          setSelected(card);
                          setMessage('已选择此来源，请补充假设与触发条件；不会自动保存或运行。');
                        }}
                      />
                    ))}
                  </div>
                  {selected && (
                    <ResearchReferenceDraft
                      key={`${selected.id}:${scopeKey}:${chatId ?? ''}`}
                      reference={selected.reference}
                      client={client}
                      scopes={scopes}
                      chatId={chatId}
                    />
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
