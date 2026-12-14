import { DailyData } from './DailyData.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  MarketOverviewInputSchema,
  OverviewIndexSchema,
} from '../../../../../packages/contracts/src/market-overview.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { TaskCard } from '../../shared/task-cards.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';

export function MarketOverview({
  client,
  scopes,
  disabled,
  chatId,
}: {
  client: ApiClient;
  scopes: readonly string[];
  disabled: boolean;
  chatId?: string;
}): ReactNode {
  const allowed = scopes.includes('market');
  return (
    <Workspace
      key={`${chatId ?? ''}:${allowed}`}
      client={client}
      allowed={allowed}
      disabled={disabled}
    />
  );
}
function Workspace({
  client,
  allowed,
  disabled,
}: {
  client: ApiClient;
  allowed: boolean;
  disabled: boolean;
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [treasury, setTreasury] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<TaskResult | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function clear(): void {
    active.current?.abort();
    setResult(null);
    setError(null);
    setBusy(false);
  }
  async function refresh(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!allowed || disabled || busy) return;
    const form = new FormData(event.currentTarget);
    clear();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const parsed = MarketOverviewInputSchema.safeParse({
        exchange: form.get('exchange'),
        indices: form.getAll('indices'),
        ...(treasury ? { treasury: { from: form.get('from'), to: form.get('to') } } : {}),
      });
      if (!parsed.success)
        throw new UiInputError(
          '请选择交易所和1至4个不同指数；利率起止日期须有效、先后有序，且最多包含90个日期。',
        );
      const overview = parsed.data;
      const value = await client.write(
        '/api/tasks/research_market',
        {
          input: {
            question: t('按明确市场和日期读取只读市场总览，说明来源时点、延迟和缺失。'),
            overview,
          },
          allowedScopes: ['market'],
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setResult(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="panel" aria-label={t('市场总览工作区')}>
      <h3>{t('市场总览')}</h3>
      <p>{t('市场时段、指数和利率分别显示来源时点与延迟；打开不会自动查询。')}</p>
      <button
        type="button"
        data-feature-target="overview"
        aria-expanded={open}
        onClick={() => {
          clear();
          setOpen(!open);
        }}
      >
        {open ? t('收起市场总览') : t('打开市场总览')}
      </button>
      {open && (
        <>
          {!allowed && <p role="status">{t('请先单独允许“市场数据”。')}</p>}
          <DailyData client={client} disabled={disabled} allowed={allowed} ranks={false} />
          <form
            onInput={clear}
            onChange={clear}
            onSubmit={(event) => {
              void refresh(event);
            }}
          >
            <fieldset disabled={!allowed || disabled || busy}>
              <legend>{t('本次总览范围')}</legend>
              <label>
                {t('交易所')}
                <select name="exchange" required defaultValue="NASDAQ">
                  <option value="NASDAQ">NASDAQ</option>
                  <option value="NYSE">NYSE</option>
                </select>
              </label>
              <fieldset>
                <legend>{t('指数（至少选择一个）')}</legend>
                {OverviewIndexSchema.options.map((symbol) => (
                  <label className="check" key={symbol}>
                    <input
                      type="checkbox"
                      name="indices"
                      value={symbol}
                      defaultChecked={symbol === '^GSPC'}
                    />
                    {symbol}
                  </label>
                ))}
              </fieldset>
              <label className="check">
                <input
                  type="checkbox"
                  checked={treasury}
                  onChange={(event) => setTreasury(event.target.checked)}
                />
                {t('同时查询美国国债利率（明确日期，最多90个日期）')}
              </label>
              {treasury && (
                <div className="form-grid">
                  <label>
                    {t('利率起日')}
                    <input type="date" name="from" required />
                  </label>
                  <label>
                    {t('利率止日')}
                    <input type="date" name="to" required />
                  </label>
                </div>
              )}
              <button type="submit">{busy ? t('读取总览中') : t('刷新所选市场总览')}</button>
            </fieldset>
          </form>
          {busy && (
            <button type="button" onClick={clear}>
              {t('取消读取总览')}
            </button>
          )}
          <ErrorNotice error={error} />
          {result && <TaskCard result={result} client={client} scopes={['market']} />}
        </>
      )}
    </section>
  );
}
