import {
  calendarBody,
  calendarResponse,
  compareEarningsObservations,
  type CalendarReading,
  type CalendarDiff,
} from './earnings-observations.ts';
import { EarningsChanges } from './research/EarningsChanges.tsx';
import { EarningsFilePicker } from './EarningsFilePicker.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { EarningsCalendarQuerySchema } from '../../../../../packages/contracts/src/earnings-calendar.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { TaskCard } from '../../shared/task-cards.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';

export function EarningsCalendarWorkbench({
  client,
  scopes,
}: {
  client: ApiClient;
  scopes: string[];
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [query, setQuery] = useState<CalendarReading | null>(null);
  const [diff, setDiff] = useState<CalendarDiff | null>(null);
  const [fromFile, setFromFile] = useState(false);
  const files = scopes.includes('files');
  const report = result?.task === 'research_market' ? result.data?.calendarView : undefined;
  const nextWindow = report?.window?.next;
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  const allowed = scopes.includes('market');
  function clear(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setResult(null);
    setQuery(null);
    setDiff(null);
    setError(null);
  }
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!allowed || (!files && fromFile)) {
      clear();
      setFromFile(false);
    }
  }, [allowed, files, fromFile]);
  async function run(input: CalendarReading, refresh = false): Promise<void> {
    if (!allowed || request.current || (input.fileId && !files)) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setDiff(null);
    setResult(null);
    setError(null);
    setQuery(null);
    try {
      const next = await client.write(
        '/api/tasks/research_market',
        calendarBody(input, t('核对财报日期、来源和变更，保留来源范围限制。')),
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (request.current === controller && !controller.signal.aborted) {
        const view = calendarResponse(next, input);
        if (refresh && report) setDiff(compareEarningsObservations(report, view));
        setResult(next);
        setQuery(input);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setError(null);
    try {
      const data = new FormData(event.currentTarget);
      const page = String(data.get('page') ?? '');
      const limit = String(data.get('limit') ?? '');
      if (!/^\d{1,4}$/.test(page) || !/^\d{1,3}$/.test(limit))
        throw new UiInputError('来源页和返回上限必须是整数。');
      const input = EarningsCalendarQuerySchema.parse({
        from: data.get('from'),
        to: data.get('to'),
        symbols: String(data.get('symbols') ?? '')
          .trim()
          .toUpperCase()
          .split(/[\s,]+/)
          .filter(Boolean),
        timeZone: data.get('timeZone'),
        page: Number(page),
        limit: Number(limit),
      });
      const fileId = String(data.get('calendarFileId') ?? '');
      if (fromFile && (!files || !fileId || input.page !== 0 || !input.symbols.length))
        throw new UiInputError('请选择日历文件和标的，并将来源页设为 0。');
      void run({ calendar: input, ...(fromFile ? { fileId } : {}) });
    } catch (failure) {
      setError(failure);
    }
  }
  return (
    <section className="panel" aria-label={t('财报日历工作区')}>
      <button
        type="button"
        data-feature-target="calendar"
        aria-expanded={open}
        onClick={() => {
          clear();
          setOpen(!open);
        }}
      >
        {open ? t('收起财报日历') : t('打开财报日历')}
      </button>
      {open && (
        <>
          <p>
            {t('选择来源日期和标的，跨度最多 90 天。仅换算能够核对的发布时间，来源日期保持原样。')}
          </p>
          {!allowed && <p role="status">{t('请先允许本轮市场数据权限。')}</p>}
          <form aria-label={t('财报日历查询')} onChange={clear} onSubmit={submit}>
            <fieldset disabled={busy || !allowed}>
              <legend>{t('日历范围')}</legend>
              <label>
                <input
                  type="checkbox"
                  name="useCalendarFile"
                  checked={fromFile}
                  disabled={!files}
                  onChange={(event) => setFromFile(event.target.checked)}
                />
                {t('使用已导入日历，需导入资料权限')}
              </label>
              {fromFile && <EarningsFilePicker client={client} allowed={files} onReset={clear} />}
              <div className="form-grid">
                <label>
                  {t('来源日期起')}
                  <input name="from" type="date" required />
                </label>
                <label>
                  {t('来源日期止')}
                  <input name="to" type="date" required />
                </label>
                <label>
                  {t('标的代码（选填，逗号或空格分隔）')}
                  <input name="symbols" maxLength={200} />
                </label>
                <label>
                  {t('展示时区')}
                  <select name="timeZone" required defaultValue="">
                    <option value="" disabled>
                      {t('明确选择')}
                    </option>
                    <option value="UTC">UTC</option>
                    <option value="Asia/Shanghai">Asia/Shanghai</option>
                    <option value="America/New_York">America/New_York</option>
                    <option value="Europe/London">Europe/London</option>
                  </select>
                </label>
                <label>
                  {t('来源页（从0开始）')}
                  <input
                    name="page"
                    inputMode="numeric"
                    pattern="[0-9]{1,4}"
                    defaultValue="0"
                    required
                  />
                </label>
                <label>
                  {t('最多返回行数（1–100）')}
                  <input
                    name="limit"
                    inputMode="numeric"
                    pattern="[0-9]{1,3}"
                    defaultValue="100"
                    required
                  />
                </label>
              </div>
              <button type="submit">{busy ? t('正在读取日历…') : t('读取财报日历')}</button>
            </fieldset>
          </form>
          {busy && (
            <button type="button" onClick={clear}>
              {t('取消日历读取')}
            </button>
          )}
          <ErrorNotice error={error} />
          {query && (
            <button type="button" disabled={busy || !allowed} onClick={() => void run(query, true)}>
              {t('刷新同一日历范围')}
            </button>
          )}
          {query && nextWindow && !query.fileId && (
            <button
              type="button"
              disabled={busy || !allowed}
              onClick={() => void run({ calendar: { ...query.calendar, after: nextWindow } })}
            >
              {t('继续读取本来源页')}
            </button>
          )}
          {query?.calendar.after && (
            <button
              type="button"
              disabled={busy || !allowed}
              onClick={() => void run({ calendar: { ...query.calendar, after: undefined } })}
            >
              {t('返回来源页首段')}
            </button>
          )}
          {query && report?.status === 'UNAVAILABLE' && query.calendar.after && (
            <p role="alert">{t('来源页已变化或不可用，请从页首重新读取。')}</p>
          )}
          {diff && <EarningsChanges value={diff} />}
          {result && (!fromFile || files) && (
            <TaskCard
              key={result.taskId}
              result={result}
              client={client}
              scopes={fromFile ? ['market', 'files'] : ['market']}
            />
          )}
        </>
      )}
    </section>
  );
}
