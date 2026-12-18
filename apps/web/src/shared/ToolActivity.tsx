import type { ReactNode } from 'react';
import type { TradingTaskName } from '../../../../packages/contracts/src/trading-tasks.ts';
import { useI18n, type Translate } from './i18n.tsx';
import type { MessageKey } from './messages.ts';
import './tool-activity.css';

const tasks = {
  research_market: '获取市场资料',
  assess_position: '分析持仓与成本',
  suggest_cc_roll: '分析备兑滚动',
  suggest_csp: '评估现金担保看跌期权',
  design_strategy: '构建研究策略',
  backtest_strategy: '复核策略回测',
  draft_order: '准备订单草案',
  reconcile_account: '核查账户记录',
  research_prediction: '研究预测市场',
  prepare_portfolio_brief: '汇总持仓简报',
} as const satisfies Record<TradingTaskName, MessageKey>;

export interface ToolStep {
  task: string;
  state: 'STARTED' | 'DONE' | 'FAILED' | 'UNKNOWN';
}

function friendlyName(task: string, t: Translate): string {
  for (const [name, key] of Object.entries(tasks)) if (task === name) return t(key);
  return t('其他工具');
}
const labels = {
  DONE: '工具已完成',
  STARTED: '工具正在运行',
  FAILED: '工具调用未成功',
  UNKNOWN: '工具状态待核实',
} as const;

function Signal({ state }: { state: ToolStep['state'] }): ReactNode {
  const shape = {
    DONE: 'M5 12.5l4.5 4.5L19 7.5',
    STARTED: 'M20 11a8 8 0 1 0-4 8',
    FAILED: 'M12 7v6m0 4h.1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    UNKNOWN: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  } as const;
  return (
    <svg
      className="step-signal"
      data-state={state}
      height="18"
      width="18"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={shape[state]} />
    </svg>
  );
}

// Only observed calls are displayed. A finished answer is not proof that its calls succeeded.
export function ToolActivity({
  steps,
  running,
}: {
  steps: readonly ToolStep[];
  running: boolean;
}): ReactNode {
  const t = useI18n();
  const first = steps[0];
  if (!first) return null;
  const rows = steps.map(({ task, state }): ToolStep => ({
    task,
    state: state === 'STARTED' && !running ? 'UNKNOWN' : state,
  }));
  const summary =
    rows.find((x) => x.state === 'FAILED') ??
    rows.find((x) => x.state === 'UNKNOWN') ??
    rows.find((x) => x.state === 'STARTED') ??
    first;
  const done = rows.filter((x) => x.state === 'DONE').length;
  const one = rows.length === 1;
  return (
    <details className="tool-activity" data-state={summary.state}>
      <summary>
        <Signal state={summary.state} />
        <span className="tool-name">
          {one ? friendlyName(first.task, t) : t('本轮工具共 {count} 次', { count: rows.length })}
        </span>
        <span className="tool-phase" role="status">
          {one || summary.state !== 'DONE'
            ? t(labels[summary.state])
            : t('已完成 {done}/{count}', { done, count: rows.length })}
        </span>
        <svg
          className="tool-chevron"
          aria-hidden="true"
          viewBox="0 0 16 16"
          width="16"
          height="16"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </summary>
      <ol>
        {rows.map(({ task, state }, i) => (
          <li key={i}>
            <Signal state={state} />
            <div>
              <b>{friendlyName(task, t)}</b>
              <span>
                {t(labels[state])} · <code>{task}</code>
              </span>
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}
