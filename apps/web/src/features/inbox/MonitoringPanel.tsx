import { PublicAlertForm } from './PublicAlertForm.tsx';
import { PublicAlertDetails } from './PublicAlertDetails.tsx';
import { publicAlertInput } from './public-alert-input.ts';
import { UiInputError } from '../../shared/input-error.ts';
import { useI18n, useLanguageLocale } from '../../shared/i18n.tsx';
import { stockAlertInput, newsAlertInput } from './market-alert-input.ts';
import { HoldingsReportReader } from '../positions/HoldingsReport.tsx';
import { alertLocalTime } from './prediction-alert-input.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { z } from 'zod';
import { JsonObjectSchema, JsonValueSchema } from '../../../../../packages/contracts/src/api.ts';
import type { ApiClient } from '../../shared/api.ts';
import { localizedDisplay, document } from '../../shared/models.ts';
import { EmptyState, ErrorNotice } from '../../shared/ui.tsx';
import { RunDiagnosticsView } from '../../shared/RunDiagnosticsView.tsx';

const rowSchema = z
  .object({ id: z.string(), revision: z.number(), enabled: z.boolean() })
  .catchall(JsonValueSchema);
const monitorSchema = z.object({
  alerts: z.array(rowSchema),
  jobs: z.array(rowSchema),
  watches: z.array(rowSchema),
});
type MonitorState = z.infer<typeof monitorSchema>;
function minutes(form: FormData, key: string): number {
  const text = String(form.get(key) ?? '').trim();
  const value = Number(text) * 60_000;
  if (!text || !Number.isSafeInteger(value) || value <= 0)
    throw new UiInputError('请明确有效的正数分钟间隔。');
  return value;
}

export function MonitoringPanel({
  client,
  onNotified,
}: {
  client: ApiClient;
  onNotified?: () => void;
}): ReactNode {
  const t = useI18n();
  const locale = useLanguageLocale();
  const display = (value: unknown): string => localizedDisplay(value, t);
  const localTime = (value: unknown, zone: unknown): string =>
    alertLocalTime(value, zone, locale, t);
  const [data, setData] = useState<MonitorState | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState('HOLDINGS_BRIEF');
  const [cadence, setCadence] = useState('INTERVAL');
  const request = useRef<AbortController | null>(null);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const value = await client.get('/api/monitoring', monitorSchema, signal);
      if (!signal.aborted) setData(value);
    },
    [client],
  );
  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    void load(controller.signal).catch((failure) => {
      if (!controller.signal.aborted) setError(failure);
    });
    return () => request.current?.abort();
  }, [load]);
  async function perform(work: (signal: AbortSignal) => Promise<unknown>): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      await work(controller.signal);
      await load(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure);
        // A failed source read still commits diagnostics and the next scheduled time.
        try {
          await load(controller.signal);
        } catch {
          if (!controller.signal.aborted) setData(null);
        }
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function createAlert(event: FormEvent<HTMLFormElement>, news = false): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await perform(async (signal) =>
      client.write(
        '/api/monitoring/alerts',
        news ? newsAlertInput(form) : stockAlertInput(form),
        JsonObjectSchema,
        'POST',
        signal,
      ),
    );
  }
  async function configureJob(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await perform(async (signal) =>
      client.write(
        '/api/monitoring/jobs',
        {
          kind,
          ...(kind === 'HOLDINGS_BRIEF'
            ? { accountId: String(form.get('accountId') ?? '').trim() }
            : { conditionId: String(form.get('conditionId') ?? '').trim() }),
          ...(kind === 'HOLDINGS_BRIEF' && cadence === 'DAILY'
            ? {
                dailySchedule: {
                  kind: 'DAILY',
                  timeZone: String(form.get('timeZone') ?? '').trim(),
                  localTime: String(form.get('localTime') ?? ''),
                },
              }
            : { intervalMs: minutes(form, 'interval'), dailySchedule: null }),
          enabled: form.get('enabled') === 'on',
        },
        JsonObjectSchema,
        'POST',
        signal,
      ),
    );
  }
  return (
    <section className="panel monitoring-panel" aria-label={t('提醒与后台只读监控')}>
      <header className="section-heading">
        <h3>{t('提醒与后台只读监控')}</h3>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void perform(async () => undefined);
          }}
        >
          {t('刷新')}
        </button>
      </header>
      <p className="fine-print">
        {t(
          '价格提醒只发送本地通知，订单跟踪只查状态。持仓简报和条件检查都不能代替逐笔 Human in the loop；应用退出后本地调度停止。',
        )}
      </p>
      <ErrorNotice error={error} />
      <PublicAlertForm
        busy={busy}
        save={(form, done) =>
          perform(async (signal) => {
            const input = publicAlertInput(form);
            await client.write('/api/monitoring/alerts', input, JsonObjectSchema, 'POST', signal);
            if (!signal.aborted) done();
          })
        }
      />
      <details>
        <summary>{t('新增股票价格提醒')}</summary>
        <form
          aria-label={t('股票价格提醒')}
          onSubmit={(event) => {
            void createAlert(event);
          }}
        >
          <div className="form-grid">
            <label>
              {t('提醒名称')}
              <input name="name" required />
            </label>
            <label>
              {t('标的代码')}
              <input name="symbol" required />
            </label>
            <label>
              {t('比较方向')}
              <select name="comparator" required defaultValue="">
                <option value="">{t('请选择')}</option>
                <option value="gte">{t('价格达到或高于')}</option>
                <option value="lte">{t('价格达到或低于')}</option>
              </select>
            </label>
            <label>
              {t('阈值')}
              <input type="number" name="threshold" required step="any" />
            </label>
            <label>
              {t('价格币种')}
              <input
                name="currency"
                required
                pattern="[A-Za-z]{3}"
                maxLength={3}
                placeholder={t('例如 USD')}
              />
            </label>
            <label>
              {t('显示时区（IANA）')}
              <input name="timezone" required placeholder={t('例如 Asia/Shanghai')} />
            </label>
            <label>
              {t('检查间隔 / 分钟')}
              <input type="number" name="interval" min="0.01" required step="any" />
            </label>
            <label>
              {t('允许数据年龄 / 分钟')}
              <input type="number" name="maxAge" min="0.01" required step="any" />
            </label>
          </div>
          <label className="check">
            <input name="once" type="checkbox" />
            {t('仅触发一次')}
          </label>
          <button type="submit" disabled={busy}>
            {t('保存价格提醒')}
          </button>
        </form>
      </details>
      <details>
        <summary>{t('新增新闻事件提醒')}</summary>
        <p>
          {t(
            '只统计当前返回页中未提醒过的文章，按标题关键词筛选。取得时间与发布时间分别核对；发布时间缺少明确时区时阻断，不保证覆盖所有新闻。',
          )}
        </p>
        <form
          aria-label={t('新闻事件提醒')}
          onSubmit={(event) => {
            void createAlert(event, true);
          }}
        >
          <div className="form-grid">
            <label>
              {t('提醒名称')}
              <input name="name" required />
            </label>
            <label>
              {t('标的代码')}
              <input name="symbol" required />
            </label>
            <label>
              {t('标题关键词（选填，按字面匹配）')}
              <input name="keyword" maxLength={100} />
            </label>
            <label>
              {t('累计未提醒文章阈值 / 当前页篇数')}
              <input name="threshold" type="number" min="1" max="100" required />
            </label>
            <label>
              {t('最早发布时间 ISO（必须含时区）')}
              <input name="since" required placeholder={t('例如 2026-12-08T09:00:00+08:00')} />
            </label>
            <label>
              {t('滚动回看小时（1–168）')}
              <input name="lookback" type="number" min="1" max="168" required />
            </label>
            <label>
              {t('检查间隔 / 分钟')}
              <input name="interval" type="number" min="0.01" step="any" required />
            </label>
            <label>
              {t('允许取得数据年龄 / 分钟')}
              <input name="maxAge" type="number" min="0.01" step="any" required />
            </label>
            <label>
              {t('显示时区（IANA）')}
              <input name="timezone" required placeholder={t('例如 Asia/Shanghai')} />
            </label>
          </div>
          <label className="check">
            <input name="once" type="checkbox" />
            {t('仅提醒一次')}
          </label>
          <p>
            {t(
              '按原文URL去重，暂停/重启保留已提醒记录；达到10000个去重记录时停止投递并显示错误，不自动遗忘。未达到阈值的文章仍可能在下一次同窗口中累计。',
            )}
          </p>
          <button type="submit" disabled={busy}>
            {t('保存新闻提醒')}
          </button>
        </form>
      </details>
      <details>
        <summary>{t('新增持仓简报或条件检查')}</summary>
        <form
          onSubmit={(event) => {
            void configureJob(event);
          }}
        >
          <label>
            {t('任务类型')}
            <select value={kind} onChange={(event) => setKind(event.target.value)}>
              <option value="HOLDINGS_BRIEF">{t('持仓研究简报')}</option>
              <option value="CONDITION">{t('已存在的本地条件规则')}</option>
            </select>
          </label>
          {kind === 'HOLDINGS_BRIEF' ? (
            <label>
              {t('已配置的只读账户')}
              <input name="accountId" required />
            </label>
          ) : (
            <label>
              {t('已存在的条件规则ID')}
              <input name="conditionId" required />
            </label>
          )}
          {kind === 'HOLDINGS_BRIEF' && (
            <label>
              {t('通知周期')}
              <select value={cadence} onChange={(event) => setCadence(event.target.value)}>
                <option value="INTERVAL">{t('固定间隔')}</option>
                <option value="DAILY">{t('每天指定时间')}</option>
              </select>
            </label>
          )}
          {kind === 'HOLDINGS_BRIEF' && cadence === 'DAILY' ? (
            <>
              <label>
                {t('本地时间')}
                <input name="localTime" type="time" required />
              </label>
              <label>
                {t('IANA 时区')}
                <input name="timeZone" placeholder={t('例如 Asia/Shanghai')} required />
              </label>
              <p>
                {t(
                  '夏令时缺失的时间跳过，重复时间取第一次。重启合并漏跑；手动生成不消耗下一次定时。失败会退避，五次失败暂停。每天包含周末。',
                )}
              </p>
            </>
          ) : (
            <label>
              {t('检查间隔 / 分钟')}
              <input name="interval" type="number" min="0.01" step="any" required />
            </label>
          )}
          <label className="check">
            <input name="enabled" type="checkbox" />
            {t('我明确启用周期检查；规则触发也不自动提交券商订单')}
          </label>
          <button type="submit" disabled={busy}>
            {t('保存监控任务')}
          </button>
        </form>
      </details>
      {data && !data.alerts.length && !data.jobs.length && !data.watches.length && (
        <EmptyState title={t('没有启用的监控记录')}>
          {t('在这里明确创建研究提醒，或在订单卡中选择只读跟踪。')}
        </EmptyState>
      )}
      {data?.alerts.map((alert) => (
        <article className="notification" key={alert.id}>
          <div>
            <h4>{display(alert.name)}</h4>
            {alert.publicTarget ? (
              <PublicAlertDetails entry={alert} />
            ) : (
              <>
                {' '}
                <p>
                  {alert.event
                    ? t('新闻 / {symbol} / 标题关键词{keyword}', {
                        symbol: display(document(alert.event).symbol),
                        keyword: display(document(alert.event).keyword),
                      })
                    : alert.prediction
                      ? t('{platform} / {id} / {outcome} · 报价字段{quote}', {
                          platform: display(document(alert.prediction).platform),
                          id: display(document(alert.prediction).marketId),
                          outcome: display(document(alert.prediction).outcomeLabel),
                          quote: display(document(alert.prediction).quote),
                        })
                      : display(document(alert.sourceArgs).symbol)}{' '}
                  · {display(alert.comparator)} {display(alert.threshold)}{' '}
                  {alert.event
                    ? t('篇未提醒文章（当前页）')
                    : alert.prediction
                      ? t('USD/每1 USD兑付')
                      : alert.stock
                        ? display(document(alert.stock).currency)
                        : t('旧记录未绑定币种/身份')}{' '}
                  · {alert.enabled ? t('已启用') : t('已暂停')}
                </p>
                <p>
                  {t('最近检查{at} · 值{value}', {
                    at: localTime(alert.lastCheckedAt, alert.timezone),
                    value: display(alert.lastValue),
                  })}
                </p>
              </>
            )}{' '}
            {(alert.prediction || alert.stock) && (
              <p className="fine-print">
                {t('最近有效源时点{at}', { at: localTime(alert.lastSourceAsOf, alert.timezone) })}
              </p>
            )}
            {alert.event && (
              <p className="fine-print">
                {t('最近取得时间{at}；起始{since}；滚动{hours}小时；不代表完整事件日历。', {
                  at: localTime(alert.lastSourceReceivedAt, alert.timezone),
                  since: display(document(alert.event).since),
                  hours: display(document(alert.event).lookbackHours),
                })}
              </p>
            )}
            <p className="fine-print">
              {t('检查间隔{minutes}分钟 · 后台调度{state} · 本地收件箱', {
                minutes:
                  typeof alert.intervalMs === 'number' ? alert.intervalMs / 60000 : t('未知'),
                state:
                  alert.schedulerRunning === true
                    ? t('已启用（应用运行时）')
                    : t('未启用，可手动检查'),
              })}
            </p>
            {alert.lastError && (
              <p>
                {display(document(alert.lastError).code)} ·{' '}
                {display(document(alert.lastError).message)}
              </p>
            )}
            <RunDiagnosticsView value={alert.diagnostics} />
          </div>
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void perform((signal) =>
                  client.write(
                    `/api/monitoring/alerts/${encodeURIComponent(alert.id)}`,
                    { revision: alert.revision, enabled: !alert.enabled },
                    JsonObjectSchema,
                    'PATCH',
                    signal,
                  ),
                );
              }}
            >
              {alert.enabled ? t('暂停提醒') : t('恢复提醒')}
            </button>
            <button
              type="button"
              disabled={busy || !alert.enabled}
              onClick={() => {
                void perform(async (signal) => {
                  const value = await client.write(
                    `/api/monitoring/alerts/${encodeURIComponent(alert.id)}/evaluate`,
                    {},
                    JsonObjectSchema,
                    'POST',
                    signal,
                  );
                  if (!signal.aborted && value.notification) onNotified?.();
                });
              }}
            >
              {t('立即检查一次')}
            </button>
          </div>
        </article>
      ))}
      {data?.jobs.map((job) => (
        <article className="notification" key={job.id}>
          <div>
            <h4>{job.kind === 'HOLDINGS_BRIEF' ? t('持仓简报') : t('本地条件检查')}</h4>
            <p>
              {t('{id} · {state} · 最近运行{at}', {
                id: display(job.accountId ?? job.conditionId),
                state: job.enabled ? t('已启用') : t('已暂停'),
                at: display(job.lastRunAt),
              })}
            </p>
            <p>
              {job.dailySchedule
                ? t('每天{time} / {zone}', {
                    time: display(document(job.dailySchedule).localTime),
                    zone: display(document(job.dailySchedule).timeZone),
                  })
                : t('间隔{minutes}分钟', {
                    minutes:
                      typeof job.intervalMs === 'number' ? job.intervalMs / 60000 : t('未知'),
                  })}{' '}
              ·{' '}
              {t('下一次{at}', {
                at:
                  typeof job.nextRunAt === 'number'
                    ? new Date(job.nextRunAt).toISOString()
                    : t('未知'),
              })}
            </p>
            <p>{display(document(job.lastError).message)}</p>
            <RunDiagnosticsView value={job.diagnostics} />
            {typeof job.reportId === 'string' && typeof job.accountId === 'string' && (
              <HoldingsReportReader
                key={`${job.accountId}:${job.reportId}`}
                client={client}
                accountId={job.accountId}
                reportId={job.reportId}
              />
            )}
          </div>
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void perform((signal) =>
                  client.write(
                    `/api/monitoring/jobs/${encodeURIComponent(job.id)}`,
                    {
                      revision: job.revision,
                      kind: job.kind,
                      intervalMs: job.intervalMs,
                      ...(job.dailySchedule ? { dailySchedule: job.dailySchedule } : {}),
                      enabled: !job.enabled,
                      ...(typeof job.accountId === 'string' ? { accountId: job.accountId } : {}),
                      ...(typeof job.conditionId === 'string'
                        ? { conditionId: job.conditionId }
                        : {}),
                    },
                    JsonObjectSchema,
                    'PATCH',
                    signal,
                  ),
                );
              }}
            >
              {job.enabled ? t('暂停任务') : t('恢复任务')}
            </button>
            <button
              type="button"
              disabled={busy || !job.enabled}
              onClick={() => {
                void perform((signal) =>
                  client.write(
                    `/api/monitoring/jobs/${encodeURIComponent(job.id)}/run`,
                    {},
                    JsonObjectSchema,
                    'POST',
                    signal,
                  ),
                );
              }}
            >
              {t('立即运行一次')}
            </button>
          </div>
        </article>
      ))}
      {data?.watches.map((watch) => (
        <article className="notification" key={watch.id}>
          <div>
            <h4>{t('订单只读跟踪')}</h4>
            <p>
              {t('{id} · {state} · 最近查询{at}', {
                id: watch.id,
                state: watch.enabled ? t('已启用') : t('已停止'),
                at: display(watch.lastCheckedAt),
              })}
            </p>
            <p>{display(watch.stoppedReason ?? document(watch.lastError).message)}</p>
            <RunDiagnosticsView value={watch.diagnostics} />
          </div>
          {watch.enabled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void perform((signal) =>
                  client.write(
                    `/api/monitoring/orders/${encodeURIComponent(watch.id)}`,
                    { revision: watch.revision, enabled: false },
                    JsonObjectSchema,
                    'PUT',
                    signal,
                  ),
                );
              }}
            >
              {t('暂停跟踪')}
            </button>
          )}
        </article>
      ))}
    </section>
  );
}
