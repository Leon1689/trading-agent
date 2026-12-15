import { ibkrPaperAccountPattern } from '../../../../../packages/contracts/src/account-id.ts';
import { MonitorPaperSession } from './MonitorPaperSession.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { RunDiagnosticsView } from '../../shared/RunDiagnosticsView.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { z } from 'zod';
import { MonitorStatusSchema } from '../../../../../packages/contracts/src/strategy-monitor-api.ts';
import { readRuleBacktestFile } from './rule-backtest-input.ts';
import type { MessageKey } from '../../shared/messages.ts';
import {
  StrategyArchiveSchema,
  StrategyMonitorSchema,
  StrategyMonitorStartSchema,
} from '../../../../../packages/contracts/src/strategy-controls.ts';
import type { ApiClient } from '../../shared/api.ts';
import { Metric } from '../../shared/ui.tsx';
import { MonitorFailureNotice } from './MonitorFailureNotice.tsx';

const snapshotSchema = z.object({
  id: z.string(),
  name: z.string(),
  asOf: z.string(),
  immutable: z.literal(true),
  authority: z.literal('USER_SUPPLIED_RULE_DATA'),
  liveMarketData: z.literal(false),
});
type Snapshot = z.infer<typeof snapshotSchema>;
type Monitor = z.infer<typeof StrategyMonitorSchema>;
const stateLabels: Record<Monitor['status'], MessageKey> = {
  RUNNING: '等待检查',
  WAITING_DATA: '等待更新数据',
  PAUSED: '已暂停',
  ERROR: '检查异常',
  ENDED: '已结束',
};
const required = (form: FormData, key: string): string => {
  const value = String(form.get(key) ?? '').trim();
  if (!value) throw new UiInputError('请完整填写监控配置，不能省略资金、费用或时间假设。');
  return value;
};

export function StrategyMonitoring({
  selectedAccountId,
  selectionRevision,
  onOrder,
  client,
  scopes,
  strategyId,
  versionId,
  version,
  archived,
  onArchived,
}: {
  client: ApiClient;
  scopes: string[];
  selectedAccountId: string;
  selectionRevision: number;
  onOrder: () => void;
  strategyId: string;
  versionId: string;
  version: number;
  archived: boolean;
  onArchived(): void;
}): ReactNode {
  const t = useI18n();
  const scopeKey = scopes.join(',');
  const [status, setStatus] = useState<z.infer<typeof MonitorStatusSchema> | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [mode, setMode] = useState('LOCAL_MONITOR');
  const command = useRef<AbortController | null>(null);
  const reload = useCallback(
    async (signal?: AbortSignal) => {
      const value = await client.get(
        `/api/strategy-monitors?allowedScopes=${encodeURIComponent(scopeKey)}`,
        MonitorStatusSchema,
        signal,
      );
      if (!signal?.aborted) setStatus(value);
    },
    [client, scopeKey],
  );
  useEffect(() => {
    const controller = new AbortController();
    setStatus(null);
    setSnapshot(null);
    setBusy(false);
    setError(null);
    void reload(controller.signal).catch((failure) => {
      if (!controller.signal.aborted) setError(failure);
    });
    return () => {
      controller.abort();
      command.current?.abort();
    };
  }, [reload, versionId]);
  async function perform(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    command.current?.abort();
    const controller = new AbortController();
    command.current = controller;
    const signal = controller.signal;
    setBusy(true);
    setError(null);
    try {
      await work(signal);
      signal.throwIfAborted();
      await reload(signal);
    } catch (failure) {
      if (!signal.aborted) {
        setError(failure);
        // Refresh the observation after a conflict, but never retry a human command.
        try {
          await reload(signal);
        } catch {
          /* Keep the original failure. */
        }
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  async function upload(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSnapshot(null);
    await perform(async (signal) => {
      const file = form.get('snapshot');
      if (!(file instanceof File) || !file.size)
        throw new UiInputError('请选择规则数据 JSON 文件。');
      if (file.size > 3 * 1024 * 1024) throw new UiInputError('规则数据文件不能超过3 MiB。');
      const data = await readRuleBacktestFile(file, signal);
      signal.throwIfAborted();
      const saved = await client.write(
        '/api/strategy-data',
        { input: { name: file.name, data }, allowedScopes: scopes },
        snapshotSchema,
        'POST',
        signal,
      );
      if (!signal.aborted) setSnapshot(saved);
    });
  }
  async function start(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await perform(async (signal) => {
      if (!snapshot) throw new UiInputError('请先导入已核对的规则数据快照。');
      if (form.get('acknowledge') !== 'on')
        throw new UiInputError('请核对静态数据和人工确认边界。');
      const parsedInput = StrategyMonitorStartSchema.safeParse({
        strategyVersionId: versionId,
        mode,
        ...(mode === 'PAPER_DRAFT_ONLY' ? { accountId: required(form, 'accountId') } : {}),
        intervalSeconds: Number(required(form, 'intervalSeconds')),
        checkDelaySeconds: Number(required(form, 'checkDelaySeconds')),
        startDate: required(form, 'startDate'),
        costs: {
          costBps: Number(required(form, 'costBps')),
          annualRiskFreeRate: Number(required(form, 'annualRiskFreeRate')),
          periodsPerYear: Number(required(form, 'periodsPerYear')),
        },
        source: { kind: 'UPLOADED_SNAPSHOT', snapshotId: snapshot.id },
      });
      if (!parsedInput.success)
        throw new UiInputError('请核对监控模式、账户、日期、间隔和费用的类型与范围。');
      const input = parsedInput.data;
      await client.write(
        '/api/strategy-monitors',
        { input, allowedScopes: scopes },
        StrategyMonitorSchema,
        'POST',
        signal,
      );
    });
  }
  async function mutate(row: Monitor, action: 'pause' | 'resume' | 'end'): Promise<void> {
    await perform(async (signal) => {
      await client.write(
        `/api/strategy-monitors/${action}`,
        { input: { id: row.id, expectedRevision: row.revision }, allowedScopes: scopes },
        StrategyMonitorSchema,
        'POST',
        signal,
      );
    });
  }
  async function archive(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const confirmed = new FormData(event.currentTarget).get('confirmArchive') === 'on';
    await perform(async (signal) => {
      if (!confirmed) throw new UiInputError('请先确认归档范围。');
      await client.write(
        '/api/strategies/archive',
        { input: { strategyId, expectedVersion: version, confirmed }, allowedScopes: scopes },
        StrategyArchiveSchema,
        'POST',
        signal,
      );
      if (!signal.aborted) onArchived();
    });
  }
  const monitors = status?.monitors.filter((row) => row.strategyId === strategyId) ?? [];
  return (
    <section className="strategy-monitoring" aria-label={t('策略监控和历史保留')}>
      <h4>{t('策略监控')}</h4>
      <p>
        {t(
          '保存策略不会启动监控。这里只评估你导入的数据；没有实时行情更新。PAPER 模式只生成待补充草案，每笔提交仍需在收件箱点击 Human in the loop。',
        )}
      </p>
      <MonitorFailureNotice error={error} />
      {status && (
        <p className="fine-print">
          {t('可见监控中占用名额的数量')}{' '}
          {
            status.monitors.filter((row) => row.status !== 'PAUSED' && row.status !== 'ENDED')
              .length
          }{' '}
          · {t('并行上限')}
          {status.limits.maxActiveMonitors}
          {t('；部署监控')}
          {status.limits.enabled ? t('已启用') : t('已停用')}
          {t('；PAPER拟单信号有效期')} {status.limits.maxPaperSignalAgeMs / 3600000}
          {t('小时。当前版本')}
          {version}。
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void perform(async () => {});
        }}
      >
        {t('刷新监控状态')}
      </button>
      {monitors.length === 0 && <p>{t('此策略尚未启动监控。')}</p>}
      {monitors.map((row) => (
        <article key={row.id} className="panel">
          <h5>
            {row.mode === 'LOCAL_MONITOR' ? t('本地研究监控') : t('IBKR PAPER 草案监控')} ·{' '}
            {t(stateLabels[row.status])}
          </h5>
          <dl className="metrics">
            <Metric label={t('策略版本')} value={row.strategyVersionId} />
            <Metric label={t('监控修订号')} value={row.revision} />
            <Metric
              label={t('占用监控名额')}
              value={row.status === 'PAUSED' || row.status === 'ENDED' ? t('否') : t('是')}
            />
            <Metric label={t('数据截至')} value={row.lastDataAsOf} />
            <Metric label={t('上次交易日')} value={row.lastSessionDate} />
            <Metric label={t('下次检查')} value={row.nextCheckAt} />
            <Metric label={t('轮询间隔（秒）')} value={row.intervalSeconds} />
            <Metric
              label={t('收盘后等待（秒）')}
              value={
                row.checkDelaySeconds === undefined
                  ? t('旧版：收盘后立即可检查')
                  : row.checkDelaySeconds
              }
            />
            <Metric
              label={t('暂停原因')}
              value={
                row.pausedReason === 'PAPER_EXECUTION_DENIED'
                  ? t('模拟账户授权已失效，请核对后人工恢复。')
                  : row.pausedReason
              }
            />
          </dl>
          {row.lastError && (
            <p role="status">
              {t('检查失败：')}
              {row.lastError}
              {t('。未自动提交订单。')}
            </p>
          )}
          <RunDiagnosticsView value={row.diagnostics} />
          {!busy && row.mode === 'PAPER_DRAFT_ONLY' && row.status !== 'ENDED' && row.accountId && (
            <MonitorPaperSession
              key={JSON.stringify([
                row.id,
                row.revision,
                row.accountId,
                scopeKey,
                selectedAccountId,
                selectionRevision,
              ])}
              client={client}
              id={row.id}
              revision={row.revision}
              accountId={row.accountId}
              scopes={scopes}
              selectedAccountId={selectedAccountId}
              selectionRevision={selectionRevision}
            />
          )}
          {row.mode === 'PAPER_DRAFT_ONLY' &&
            row.lastDraftId &&
            scopes.includes('trade') &&
            row.accountId === selectedAccountId && (
              <div>
                <p>
                  {t('最近拟单编号')} <code>{row.lastDraftId}</code>
                </p>
                <button type="button" disabled={busy} onClick={onOrder}>
                  {t('到收件箱核对草案')}
                </button>
              </div>
            )}
          <div className="actions">
            {row.status !== 'ENDED' && row.status !== 'PAUSED' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void mutate(row, 'pause');
                }}
              >
                {t('暂停')}
              </button>
            )}
            {row.status === 'PAUSED' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void mutate(row, 'resume');
                }}
              >
                {t('人工恢复')}
              </button>
            )}
            {row.status !== 'ENDED' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void mutate(row, 'end');
                }}
              >
                {t('结束此监控')}
              </button>
            )}
            {row.status !== 'ENDED' && snapshot && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void perform(async (signal) => {
                    await client.write(
                      '/api/strategy-monitors/replace-snapshot',
                      {
                        input: {
                          id: row.id,
                          expectedRevision: row.revision,
                          snapshotId: snapshot.id,
                        },
                        allowedScopes: scopes,
                      },
                      StrategyMonitorSchema,
                      'POST',
                      signal,
                    );
                  });
                }}
              >
                {t('使用已导入的新快照')}
              </button>
            )}
          </div>
        </article>
      ))}
      {!archived && (
        <details>
          <summary>{t('导入数据并启动监控')}</summary>
          <form
            onSubmit={(event) => {
              void upload(event);
            }}
          >
            <label>
              {t('规则数据（JSON：交易日历、OHLC、来源与事件）')}
              <input
                name="snapshot"
                type="file"
                accept=".json,application/json"
                required
                disabled={busy}
                onChange={() => {
                  setSnapshot(null);
                  setError(null);
                }}
              />
            </label>
            <button disabled={busy} type="submit">
              {t('核验并保存数据快照')}
            </button>
          </form>
          {snapshot && (
            <p>
              {t('已导入')}
              {snapshot.name}
              {t('· 数据截至')}
              {snapshot.asOf}
              {t('· 用户提供，未独立核验外部来源。')}
            </p>
          )}
          <form
            onSubmit={(event) => {
              void start(event);
            }}
          >
            <label>
              {t('运行方式')}
              <select value={mode} onChange={(event) => setMode(event.target.value)}>
                <option value="LOCAL_MONITOR">{t('本地研究，只生成提醒')}</option>
                <option value="PAPER_DRAFT_ONLY">{t('IBKR PAPER，只拟订单草案')}</option>
              </select>
            </label>
            {mode === 'PAPER_DRAFT_ONLY' && (
              <label>
                {t('独立获准的 DU 模拟账户')}
                <input name="accountId" pattern={ibkrPaperAccountPattern} required />
              </label>
            )}
            <label>
              {t('研究起始日期')}
              <input name="startDate" type="date" required />
            </label>
            <label>
              {t('数据检查间隔（秒；30–86400）')}
              <input name="intervalSeconds" type="number" min="30" max="86400" required />
            </label>
            <label>
              {t('收盘后最早检查延迟（秒；0–86400）')}
              <input name="checkDelaySeconds" type="number" min="0" max="86400" required />
            </label>
            <p>
              {t(
                '延迟按绝对秒计算；不是延后信号时点，也不改变计划的开盘09:30。轮询/恢复可能晚于最早检查；静态资料未更新不重复拟单。',
              )}
            </p>
            <label>
              {t('单边费用（基点）')}
              <input name="costBps" type="number" min="0" max="10000" step="any" required />
            </label>
            <label>
              {t('年化无风险利率（小数）')}
              <input name="annualRiskFreeRate" type="number" step="any" required />
            </label>
            <label>
              {t('年观察期数')}
              <input name="periodsPerYear" type="number" min="1" max="366" required />
            </label>
            <label className="check">
              <input name="acknowledge" type="checkbox" required />
              {t('我已核对输入；静态快照没有实时更新，监控不授予订单提交权限。')}
            </label>
            <button type="submit" disabled={busy || !snapshot || !status?.limits.enabled}>
              {t('启动此版本的监控')}
            </button>
          </form>
        </details>
      )}
      {!archived && (
        <details>
          <summary>{t('从活动列表归档策略')}</summary>
          <form
            onSubmit={(event) => {
              void archive(event);
            }}
          >
            <p>
              {t('先结束此策略的所有监控。归档保留版本、回测、订单和成交审计；不会平仓或撤单。')}
            </p>
            <label className="check">
              <input name="confirmArchive" type="checkbox" required />
              {t('确认归档当前策略版本')}
              {version}
              {t('，保留全部历史。')}
            </label>
            <button type="submit" disabled={busy}>
              {t('确认归档')}
            </button>
          </form>
        </details>
      )}
      {archived && <p>{t('已归档；历史资料仍可读取。')}</p>}
    </section>
  );
}
