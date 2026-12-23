import { useEffect, useState, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  ArenaDetailResultSchema,
  type ArenaDetail,
} from '../../../../../packages/contracts/src/strategy-arena.ts';
import type { PaperCloseResult } from '../../../../../packages/contracts/src/strategy-paper-close.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n, useLanguageLocale } from '../../shared/i18n.tsx';
import { readPaperStatements } from './ibkr-statement.ts';

const issues = {
  NET_DEPOSITS: '报表净出入金与策略现金流不同',
  CASH: '现金不同',
  NAV: '净值不同',
  NO_POSITIONS: '未提供持仓明细',
  INSTRUMENT: '标的或合约不同',
  QUANTITY: '持仓数量不同',
  MARK: '持仓市值不同',
} as const;
type Props = {
  accountId: string;
  selectionRevision: number;
  detail: ArenaDetail;
  client: ApiClient;
  scopes: readonly string[];
};

export function PaperCloseReview({
  accountId,
  selectionRevision,
  detail,
  client,
  scopes,
}: Props): ReactNode {
  const t = useI18n();
  const locale = useLanguageLocale();
  const pct = (n: number): string =>
    new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(n);
  const picker = useRef<HTMLInputElement>(null);
  const task = useRef<AbortController | null>(null);
  const [report, setReport] = useState<PaperCloseResult | null>(null);
  const [problem, setProblem] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);
  useEffect(() => () => task.current?.abort(), []);
  function clear(keepFiles = false): void {
    task.current?.abort();
    setReport(null);
    setProblem('');
    setConfirmed(false);
    setBusy(false);
    if (!keepFiles && picker.current) picker.current.value = '';
    setCount(picker.current?.files?.length ?? 0);
  }
  async function compare(): Promise<void> {
    const files = Array.from(picker.current?.files ?? []);
    if (!confirmed || !files.length || busy) return;
    const { row, range } = detail;
    const controller = new AbortController();
    task.current = controller;
    const { signal } = controller;
    setBusy(true);
    setReport(null);
    setProblem('');
    let sending = false;
    try {
      const days = await readPaperStatements(files, accountId, signal);
      const dates = new Set(detail.points.map((p) => p.date));
      if (days.some((x) => !dates.has(x.date))) {
        setProblem(t('日结单日期必须在本次记录的估值日中。'));
        return;
      }
      signal.throwIfAborted();
      sending = true;
      const result = await client.write(
        '/api/strategy-research/detail',
        {
          strategyId: row.strategyId,
          runId: row.runId,
          range,
          allowedScopes: scopes,
          paperClose: { accountId, selectionRevision, dedicatedAccountConfirmed: true, days },
        },
        ArenaDetailResultSchema,
        'POST',
        signal,
      );
      if (signal.aborted) return;
      const check = result.paperClose;
      if (
        !check ||
        check.accountId !== accountId ||
        check.selectionRevision !== selectionRevision ||
        check.expected !== detail.points.length ||
        check.days.length !== days.length ||
        check.days.some((d, i) => d.date !== days[i]?.date) ||
        result.row.strategyId !== row.strategyId ||
        result.row.versionId !== row.versionId ||
        result.row.version !== row.version ||
        result.row.runId !== row.runId ||
        result.range.from !== range.from ||
        result.range.to !== range.to ||
        result.reconciliation?.sourceRef !== detail.reconciliation?.sourceRef ||
        JSON.stringify(result.cashFlowAdjustment) !== JSON.stringify(detail.cashFlowAdjustment) ||
        JSON.stringify(result.points) !== JSON.stringify(detail.points) ||
        JSON.stringify(result.row.performance) !== JSON.stringify(row.performance)
      ) {
        setProblem(t('核对结果已失效，请重新打开记录。'));
        return;
      }
      setReport(check);
    } catch {
      if (!signal.aborted)
        setProblem(
          sending
            ? t('未能核对。请重新选择模拟账户，检查权限、日期与文件总量。')
            : t('未读取日结单。请核对账户、币种、表头、金额精度和重复日期。'),
        );
    } finally {
      if (!signal.aborted) {
        if (picker.current) picker.current.value = '';
        setBusy(false);
        setCount(0);
        setConfirmed(false);
      }
    }
  }
  const verified = report?.days.filter((d) => !d.issues.length).length ?? 0;
  const errors = report?.days.filter((d) => d.issues.length) ?? [];
  const byDate = new Set(report?.days.map((d) => d.date));
  const missing = report ? detail.points.filter((d) => !byDate.has(d.date)) : [];
  return (
    <details
      className="paper-close-review"
      onToggle={(e) => {
        if (!e.currentTarget.open) clear();
      }}
    >
      <summary>{t('对照 IBKR 模拟账户日结单')}</summary>
      <p>
        {t(
          '选取英文单日 Activity Statement（CSV），每个估值日一份。仅支持美元、股票和标准美股期权。',
        )}
      </p>
      <p className="fine-print">
        {t(
          '原文件留在浏览器，仅将日期、现金、净出入金、净值和持仓交给本机核对。不保存、不联系券商。',
        )}
      </p>
      <label>
        {t('选择日结单 CSV')}
        <input
          type="file"
          multiple
          accept=".csv,text/csv"
          disabled={busy}
          ref={picker}
          onChange={() => clear(true)}
        />
      </label>
      <p className="fine-print">
        {t('每份最多 2 MiB，合计 32 MiB、366 天、5,000 行持仓。金额精确到美分。')}
      </p>
      <label className="check">
        <input
          type="checkbox"
          disabled={!count || busy}
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        {t('我已核对，这个模拟账户仅用于当前策略版本，报表与记录的收盘口径一致。')}
      </label>
      <div className="actions">
        <button
          type="button"
          disabled={!confirmed || !count || busy}
          onClick={() => void compare()}
        >
          {t('核对日结单')}
        </button>
        {!!(count || busy || report || problem) && (
          <button type="button" onClick={() => clear()}>
            {t('清除本次核对')}
          </button>
        )}
      </div>
      {problem && (
        <p role="alert" className="notice">
          {problem}
        </p>
      )}
      <div role="status" aria-busy={busy}>
        {busy && <p>{t('正在核对日结单…')}</p>}
        {report && (
          <>
            <p>
              <strong>
                {t('一致 {count} / {total} 个估值日', { count: verified, total: report.expected })}
              </strong>
              {' · '}
              {t('待核 {count} 日，缺报表 {missing} 日', {
                count: errors.length,
                missing: missing.length,
              })}
            </p>
            {errors.length > 0 && (
              <ul>
                {errors.slice(0, 20).map((d) => (
                  <li key={d.date}>
                    {d.date} · {d.issues.map((x) => t(issues[x])).join(' / ')}
                  </li>
                ))}
              </ul>
            )}
            {errors.length > 20 && <p>{t('仅列出前 20 个待核日期。')}</p>}
            {missing.length > 0 && (
              <p>
                {t('缺少日结单')} ·{' '}
                {missing
                  .slice(0, 20)
                  .map((d) => d.date)
                  .join(' · ')}
                {missing.length > 20 ? ' …' : ''}
              </p>
            )}
            {report.performance ? (
              <p>
                {t('按报表净值重算')} · {t('区间收益')} {pct(report.performance.totalReturn)} ·{' '}
                {t('最大回撤')} {pct(report.performance.maxDrawdown)}
              </p>
            ) : errors.some((d) => d.issues.includes('NET_DEPOSITS')) ? (
              <p>{t('请先核对出入金金额和日期。本次不重算收益和回撤。')}</p>
            ) : (
              <p>{t('估值日不齐、现金流未确认或基数不足，不重算收益和回撤。')}</p>
            )}
            <p className="fine-print">
              {t(
                '沿用原记录的现金流声明，仅核对这些收盘点。报表由本人提供，未验证真伪、归属或盘中回撤，原收益不变。',
              )}
            </p>
          </>
        )}
      </div>
    </details>
  );
}
