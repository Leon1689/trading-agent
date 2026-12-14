import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { DailyReport } from '../../../../../packages/contracts/src/daily-market.ts';
import { DailyReportView } from './research/DailyReport.tsx';
import { dailyInput, orderLabels } from './daily-input.ts';

function RankingFields(): ReactNode {
  const t = useI18n();
  return (
    <>
      <label>
        {t('榜单排序')}
        <select name="order">
          {Object.entries(orderLabels).map(([id, label]) => (
            <option key={id} value={id}>
              {t(label)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('代码或原始名称')}
        <input name="search" maxLength={40} />
      </label>
      <label>
        {t('行业代码（可选）')}
        <input name="industry" maxLength={12} />
      </label>
      <label>
        {t('最少成交笔数')}
        <input name="minTrades" inputMode="numeric" maxLength={28} />
      </label>
      <label>
        {t('最少成交股数')}
        <input name="minShares" inputMode="numeric" maxLength={28} />
      </label>
      <label>
        {t('最低成交额（TWD）')}
        <input name="minAmount" inputMode="numeric" maxLength={28} />
      </label>
      <label>
        {t('每页条数')}
        <select name="size" defaultValue="5">
          {[5, 10, 20, 50].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
    </>
  );
}
function CurveFields(): ReactNode {
  const t = useI18n();
  const [rates, setRates] = useState(false);
  const year = new Date().getUTCFullYear();
  return (
    <>
      <label className="daily-check">
        <input name="index" type="checkbox" defaultChecked />
        {t('台湾加权指数')}
      </label>
      <label className="daily-check">
        <input
          name="rates"
          type="checkbox"
          checked={rates}
          onChange={(e) => setRates(e.target.checked)}
        />
        {t('美国国债平价收益率')}
      </label>
      {rates && (
        <label>
          {t('美债曲线年份')}
          <input
            name="curveYear"
            type="number"
            defaultValue={year}
            min="2020"
            max={year}
            required
          />
          {t('本年或所选年最后一条可核实的日记录。')}
        </label>
      )}
    </>
  );
}

export function DailyData({
  client,
  disabled,
  allowed,
  ranks,
}: {
  client: ApiClient;
  disabled: boolean;
  allowed: boolean;
  ranks: boolean;
}): ReactNode {
  const t = useI18n();
  const form = useRef<HTMLFormElement>(null);
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<DailyReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [message, setMessage] = useState<MessageKey | ''>('');
  const [snapshot, setSnapshot] = useState<string>();
  useEffect(() => () => active.current?.abort(), []);
  function clear(): void {
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setReport(null);
    setError(null);
    setMessage('');
  }
  async function request(page: number, fresh = false): Promise<void> {
    if (!form.current || !allowed || disabled || active.current) return;
    const input = dailyInput(new FormData(form.current), ranks, page, fresh ? undefined : snapshot);
    clear();
    if (!input.success) {
      setMessage(
        ranks ? '筛选值须为非负整数，行业代码按名册原样填写。' : '选择指数或利率并核对年份。',
      );
      return;
    }
    const controller = new AbortController();
    if (fresh) setSnapshot(undefined);
    active.current = controller;
    setBusy(true);
    try {
      const response = await client.write(
        '/api/tasks/research_market',
        {
          input: {
            daily: input.data,
            question: ranks
              ? t('读取交易所盘后榜单，逐项注明口径、日期和来源。')
              : t('读取所选指数或利率，保留各自的观察日期和数据源。'),
          },
          allowedScopes: ['market'],
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted || active.current !== controller) return;
      const result =
        response.task === 'research_market' && response.status !== 'BLOCKED'
          ? response.data?.daily
          : undefined;
      if (!result || JSON.stringify(result.query) !== JSON.stringify(input.data)) {
        setMessage('日数据与本次请求不符，停止展示。');
        return;
      }
      setReport(result);
      setSnapshot(result.stocks?.snapshot);
    } catch (e) {
      if (!controller.signal.aborted) setError(e);
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  const q = report?.query;
  return (
    <section
      className="daily-workspace"
      aria-label={ranks ? t('上市股票盘后榜单') : t('日总览 · 指数与国债利率')}
    >
      <form
        ref={form}
        noValidate
        onChange={clear}
        onSubmit={(e) => {
          e.preventDefault();
          void request(1);
        }}
      >
        <fieldset disabled={disabled || !allowed || busy}>
          <legend>{ranks ? t('上市股票盘后榜单') : t('日总览 · 指数与国债利率')}</legend>
          {ranks ? <RankingFields /> : <CurveFields />}
        </fieldset>
        <div className="daily-actions">
          <button className="primary" type="submit" disabled={!allowed || disabled || busy}>
            {busy
              ? t('正在读取来源…')
              : ranks
                ? snapshot
                  ? t('在本次快照中筛选')
                  : t('获取盘后榜单')
                : t('刷新指数与利率')}
          </button>
          {ranks && snapshot && (
            <button
              type="button"
              disabled={disabled || !allowed || busy}
              onClick={() => void request(1, true)}
            >
              {t('刷新盘后数据')}
            </button>
          )}
          {busy && (
            <button type="button" onClick={clear}>
              {t('取消本次读取')}
            </button>
          )}
        </div>
      </form>
      {snapshot && (
        <p className="fine-print">
          {t('已选快照')} · <code>{snapshot.slice(0, 12)}</code>
        </p>
      )}
      <ErrorNotice error={error} />
      {message && <p role="alert">{t(message)}</p>}
      {allowed && report && (
        <>
          {report.stocks && q?.kind === 'RANK' && (
            <div className="daily-pager">
              <button
                type="button"
                disabled={disabled || busy || q.page === 1}
                onClick={() => void request(q.page - 1)}
              >
                {t('前一页')}
              </button>
              <button
                type="button"
                disabled={disabled || busy || q.page * q.size >= report.stocks.filtered}
                onClick={() => void request(q.page + 1)}
              >
                {t('后一页')}
              </button>
            </div>
          )}
          <DailyReportView value={report} />
        </>
      )}
    </section>
  );
}
