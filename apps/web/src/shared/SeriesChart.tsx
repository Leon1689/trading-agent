import type { MessageKey } from './messages.ts';
import { useI18n } from './i18n.tsx';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { chartCsv, chartSegments, selectChartRows } from './chart-data.ts';
import type { ChartColumn, ChartRow } from './chart-data.ts';
import { localizedDisplay } from './models.ts';

export function SeriesChart({
  title,
  rows,
  columns,
  note,
  dates = true,
  annotations = [],
}: {
  title: string;
  rows: ChartRow[];
  columns: ChartColumn[];
  note: string;
  dates?: boolean;
  annotations?: { key: string; label: string }[];
}): ReactNode {
  const t = useI18n();
  const id = useId();
  const [key, setKey] = useState(columns[0]?.key ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [pendingFrom, setPendingFrom] = useState('');
  const [pendingTo, setPendingTo] = useState('');
  const [error, setError] = useState<MessageKey | ''>('');
  const [expanded, setExpanded] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!expanded) {
      if (restoreFocus.current) expandButton.current?.focus();
      restoreFocus.current = false;
      return;
    }
    if (!modal.current) return;
    restoreFocus.current = true;
    const dialog = modal.current;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [expanded]);
  const [page, setPage] = useState(0);
  const column = columns.find((item) => item.key === key) ?? columns[0];
  const filtered = selectChartRows(rows, from, to);
  const graph = chartSegments(filtered, column?.key ?? '');
  const actualPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 30) - 1));
  const subset = filtered.slice(actualPage * 30, (actualPage + 1) * 30);
  function download(): void {
    const url = URL.createObjectURL(
      new Blob([chartCsv(filtered, columns, annotations)], { type: 'text/csv;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'trading-agent-series.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  }
  const content = (
    <figure className="series-chart" aria-labelledby={id}>
      <figcaption id={id}>{title}</figcaption>
      <div className="toolbar">
        {expanded ? (
          <button type="button" onClick={() => setExpanded(false)}>
            {t('关闭放大视图')}
          </button>
        ) : (
          <button
            ref={expandButton}
            type="button"
            onClick={() => setExpanded(true)}
            aria-label={t('{title}放大图表', { title })}
          >
            {t('放大图表')}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setFrom('');
            setTo('');
            setPendingFrom('');
            setPendingTo('');
            setPage(0);
            setError('');
          }}
        >
          {t('重置区间')}
        </button>
      </div>
      <form
        className="form-grid"
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const nextFrom = String(values.get('from') ?? '');
          const nextTo = String(values.get('to') ?? '');
          setPendingFrom(nextFrom);
          setPendingTo(nextTo);
          if (nextFrom && nextTo && nextFrom > nextTo) {
            setError('起始日期不能晚于截至日期；仍显示上次应用区间。');
            return;
          }
          setError('');
          setFrom(nextFrom);
          setTo(nextTo);
          setPage(0);
        }}
      >
        <label>
          {t('图表指标')}
          <select
            aria-label={t('{title}指标', { title })}
            value={column?.key ?? ''}
            onChange={(event) => setKey(event.target.value)}
          >
            {columns.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label} · {item.unit}
              </option>
            ))}
          </select>
        </label>
        {dates && (
          <>
            <label>
              {t('起始日期')}
              <input
                aria-label={t('{title}起始日期', { title })}
                type="date"
                name="from"
                value={pendingFrom}
                onInput={(event) => setPendingFrom(event.currentTarget.value)}
              />
            </label>
            <label>
              {t('截至日期')}
              <input
                aria-label={t('{title}截至日期', { title })}
                type="date"
                name="to"
                value={pendingTo}
                onInput={(event) => setPendingTo(event.currentTarget.value)}
              />
            </label>
          </>
        )}
        {dates && <button type="submit">{t('应用区间')}</button>}
      </form>
      {error && <p role="alert">{t(error)}</p>}
      <p className="fine-print" role="status">
        {t('已应用区间：{from} → {to} · {count}条', {
          from: from || t('最早观测'),
          to: to || t('最新观测'),
          count: filtered.length,
        })}
      </p>
      {graph.observations ? (
        <>
          <svg
            viewBox="0 0 600 180"
            role="img"
            aria-label={t('{title}，{metric}；{count}个已知数据点；{note}', {
              title,
              metric: column?.label ?? '',
              count: graph.observations,
              note,
            })}
          >
            <line x1="20" y1="158" x2="580" y2="158" stroke="var(--taste-line)" />
            {filtered.map((row, index) => {
              const value = row.values[column?.key ?? ''];
              if (
                value == null ||
                !Number.isFinite(value) ||
                graph.min == null ||
                graph.max == null
              )
                return null;
              const scale = Math.max(Math.abs(graph.min), Math.abs(graph.max), 1);
              const span = graph.max / scale - graph.min / scale || 1;
              const y =
                graph.max === graph.min
                  ? 90
                  : 155 - ((value / scale - graph.min / scale) / span) * 130;
              return (
                <circle
                  key={index}
                  cx={20 + (index / Math.max(1, filtered.length - 1)) * 560}
                  cy={y}
                  r="3"
                  fill="var(--taste-accent)"
                >
                  <title>{`${row.x} · ${column?.label}: ${value} ${column?.unit}`}</title>
                </circle>
              );
            })}
            {graph.paths.map((path, index) => (
              <path
                key={index}
                d={path}
                fill="none"
                stroke="var(--taste-accent)"
                strokeWidth="2.5"
              />
            ))}
          </svg>
          <p className="fine-print">
            {localizedDisplay(filtered[0]?.x, t)} → {localizedDisplay(filtered.at(-1)?.x, t)}
            {t('· 最小')}
            {localizedDisplay(graph.min, t)}
            {t('/ 最大')}
            {localizedDisplay(graph.max, t)} {column?.unit}
          </p>
        </>
      ) : (
        <p className="muted">{t('此范围没有已知值；缺失观测不以零替代。')}</p>
      )}
      <p className="fine-print">
        {note}
        {t('· 横轴按已有观测依次排列；缺失值断线。')}
      </p>
      <details>
        <summary>
          {t('查看数据表（{count}条，图表与下载使用同一范围）', { count: filtered.length })}
        </summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t('时点')}</th>
                {columns.map((item) => (
                  <th key={item.key}>
                    {item.label} / {item.unit}
                  </th>
                ))}
                {annotations.map((item) => (
                  <th key={item.key}>{item.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {subset.map((row, index) => (
                <tr key={`${row.x}-${index}`}>
                  <td>{row.x}</td>
                  {columns.map((item) => (
                    <td key={item.key}>{localizedDisplay(row.values[item.key], t)}</td>
                  ))}
                  {annotations.map((item) => (
                    <td key={item.key}>{row.annotations?.[item.key] ?? t('未提供')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="toolbar">
          <button type="button" disabled={!actualPage} onClick={() => setPage(actualPage - 1)}>
            {t('上一页')}
          </button>
          <span>
            {actualPage + 1} / {Math.max(1, Math.ceil(filtered.length / 30))}
          </span>
          <button
            type="button"
            disabled={(actualPage + 1) * 30 >= filtered.length}
            onClick={() => setPage(actualPage + 1)}
          >
            {t('下一页')}
          </button>
          <button type="button" onClick={download} disabled={!filtered.length}>
            {t('下载当前范围 CSV')}
          </button>
        </div>
      </details>
    </figure>
  );
  return expanded ? (
    <dialog
      className="chart-dialog"
      ref={modal}
      aria-label={t('{title}放大视图', { title })}
      onCancel={(event) => {
        event.preventDefault();
        setExpanded(false);
      }}
    >
      {content}
    </dialog>
  ) : (
    content
  );
}
