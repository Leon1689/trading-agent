import { StockCostWorkspace } from '../../positions/StockCostWorkspace.tsx';
import { readDisplayPreference } from '../../../shared/display-preferences.ts';
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { TaskResultSchema } from '../../../../../../packages/contracts/src/trading-tasks.ts';
import type { SecurityReview as Report } from '../../../../../../packages/contracts/src/security-review.ts';
import { useI18n } from '../../../shared/i18n.tsx';
import { ErrorNotice } from '../../../shared/ui.tsx';
import { SecurityNavigation, type SecurityNavigationState } from './security-navigation.ts';
import { reviewInput, reviewRequest, reviewResponse, validSymbol } from './security-focus.ts';
import { SecurityReviewView } from './SecurityReviewView.tsx';
export function SecurityReview({ symbol }: { symbol: unknown }): ReactNode {
  const t = useI18n();
  const nav = useContext(SecurityNavigation);
  const owner = useId();
  const select = nav?.select;
  useEffect(
    () => () =>
      select?.((current) =>
        current?.owner === owner && current.symbol === symbol ? null : current,
      ),
    [owner, symbol, select],
  );
  if (!nav || !validSymbol(symbol)) return null;
  const open =
    nav.selection?.owner === owner &&
    nav.selection.symbol === symbol &&
    nav.selection.binding === nav.binding;
  const toggle = (): void =>
    nav.select(open ? null : { owner, symbol, binding: nav.binding, attachment: null });
  return (
    <div className="security-review">
      <button
        type="button"
        disabled={!open && (!nav.allowed || nav.disabled)}
        aria-expanded={open}
        aria-controls={open ? owner : undefined}
        onClick={toggle}
      >
        {open ? t('收起个股详情') : t('打开个股详情')}
      </button>
      {open && nav.allowed && nav.costSelection && (
        <StockCostWorkspace
          client={nav.client}
          {...nav.costSelection}
          symbol={symbol}
          hidden={readDisplayPreference('amountsHidden', false)}
        />
      )}
      {!nav.allowed ? (
        <p className="fine-print">{t('个股详情需要市场数据及确定性计算权限。')}</p>
      ) : (
        open && (
          <ReviewPanel
            key={JSON.stringify([symbol, nav.binding])}
            nav={nav}
            owner={owner}
            symbol={symbol}
          />
        )
      )}
    </div>
  );
}
function ReviewPanel({
  nav,
  owner,
  symbol,
}: {
  nav: SecurityNavigationState;
  owner: string;
  symbol: string;
}): ReactNode {
  const t = useI18n();
  const [fields, setFields] = useState({ from: '', to: '', frequency: 'annual', limit: '4' });
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function attach(attachment: string | null): void {
    nav.select((current) =>
      current &&
      current.owner === owner &&
      current.symbol === symbol &&
      current.binding === nav.binding
        ? { ...current, attachment }
        : current,
    );
    if (attachment) document.getElementById('message')?.focus();
  }
  function clear(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setReport(null);
    setError(null);
    attach(null);
  }
  function edit(key: keyof typeof fields, value: string): void {
    clear();
    setFields((previous) => ({ ...previous, [key]: value }));
  }
  async function run(): Promise<void> {
    if (request.current || nav.disabled || !nav.allowed) return;
    clear();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const query = reviewInput(symbol, fields.from, fields.to, fields.frequency, fields.limit);
      const next = await nav.client.write(
        '/api/tasks/research_market',
        reviewRequest(query, nav.chatId),
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (request.current === controller && !controller.signal.aborted)
        setReport(reviewResponse(next, query));
    } catch (failure) {
      if (request.current === controller && !controller.signal.aborted) setError(failure);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <section
      id={owner}
      className="security-review-panel"
      aria-label={t('{symbol}个股详情', { symbol })}
      aria-busy={busy}
    >
      <h4>{t('{symbol}个股详情', { symbol })}</h4>
      <p className="fine-print">
        {t('日期范围仅用于复权收盘价。报价、报表与最近新闻各自保留来源时点。')}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
        className="security-review-form"
      >
        <label>
          {t('历史开始日期')}
          <input
            type="date"
            name="reviewFrom"
            required
            value={fields.from}
            onChange={(event) => edit('from', event.target.value)}
          />
        </label>
        <label>
          {t('历史结束日期')}
          <input
            type="date"
            name="reviewTo"
            required
            value={fields.to}
            onChange={(event) => edit('to', event.target.value)}
          />
        </label>
        <label>
          {t('财报周期')}
          <select
            name="reviewPeriod"
            value={fields.frequency}
            onChange={(event) => edit('frequency', event.target.value)}
          >
            <option value="annual">{t('年度')}</option>
            <option value="quarter">{t('季度')}</option>
          </select>
        </label>
        <label>
          {t('财报期数上限')}
          <input
            name="reviewLimit"
            type="text"
            inputMode="numeric"
            value={fields.limit}
            required
            onChange={(event) => edit('limit', event.target.value)}
          />
        </label>
        <button disabled={busy || nav.disabled} type="submit">
          {t('读取个股详情')}
        </button>
        {busy && (
          <button type="button" onClick={clear}>
            {t('取消读取')}
          </button>
        )}
      </form>
      {busy && <p role="status">{t('正在逐项核对来源…')}</p>}
      <ErrorNotice error={error} />
      {report && <SecurityReviewView report={report} disabled={nav.disabled} attach={attach} />}
    </section>
  );
}
