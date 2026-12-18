import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import {
  PhoneCostsSchema,
  type PhoneCosts as Costs,
} from '../../../../packages/contracts/src/private-mobile.ts';
import { StockCostCard } from '../features/positions/StockCostCard.tsx';
import { useI18n } from '../shared/i18n.tsx';
import { phonePost } from './client.ts';

export interface CostVisibility {
  visible: boolean;
  setVisible: (show: boolean) => void;
}
export function PhoneCosts({
  amounts: { visible, setVisible },
  onReady,
  symbol = '',
  inline = false,
}: {
  amounts: CostVisibility;
  onReady?: () => void;
  symbol?: string;
  inline?: boolean;
}): ReactNode {
  const t = useI18n();
  const [filter, setFilter] = useState(symbol);
  const [value, setValue] = useState<{ filter: string; report: Costs } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setValue(null);
    setFailed(false);
    if (!visible) return;
    const ctl = new AbortController();
    let timer: number | undefined;
    let last = -1;
    async function refresh(): Promise<void> {
      try {
        if (document.hidden) return;
        const report = await phonePost(
          '/phone/costs',
          filter ? { symbol: filter } : {},
          PhoneCostsSchema,
          ctl.signal,
        );
        if (ctl.signal.aborted || document.hidden) return;
        if (
          (filter && report.rows.some((r) => r.symbol !== filter)) ||
          (report.revision !== null && report.revision < last)
        )
          throw new Error('STALE');
        last = report.revision ?? last;
        setValue({ filter, report });
        setFailed(false);
      } catch {
        if (!ctl.signal.aborted) {
          setValue(null);
          setFailed(true);
        }
      } finally {
        if (!ctl.signal.aborted) timer = window.setTimeout(() => void refresh(), 5000);
      }
    }
    timer = window.setTimeout(() => void refresh(), filter ? 200 : 0);
    const offline = (): void => {
      setValue(null);
      setFailed(true);
    };
    window.addEventListener('offline', offline);
    return () => {
      window.clearTimeout(timer);
      ctl.abort();
      window.removeEventListener('offline', offline);
    };
  }, [filter, visible]);
  const report = visible && value?.filter === filter ? value.report : null;
  const hasRows = !!report?.rows.length;
  useLayoutEffect(() => {
    if (hasRows) onReady?.();
  }, [hasRows, onReady]);
  return (
    <section aria-label={t('持股成本')} className="cost-view">
      <div className="cost-header">
        <strong>{inline ? t('账本持股成本') : t('持股成本')}</strong>
        <button
          className="plain"
          type="button"
          onClick={() => {
            setValue(null);
            setVisible(!visible);
          }}
        >
          {visible ? t('暂时隐藏金额') : t('显示已授权金额')}
        </button>
      </div>
      {visible && (
        <>
          {!inline && (
            <label>
              {t('股票代码')}
              <input
                type="text"
                autoComplete="off"
                placeholder="AAPL"
                maxLength={24}
                value={filter}
                onChange={(e) => {
                  const next = e.target.value.trim().toUpperCase();
                  if (/^[A-Z0-9.^/-]*$/.test(next)) {
                    setValue(null);
                    setFilter(next);
                  }
                }}
              />
            </label>
          )}
          {failed && <p role="alert">{t('断开或数据无法核实，已隐藏旧成本。')}</p>}
          {!report && !failed && <p role="status">{t('核对成本中…')}</p>}
          {report && (
            <>
              <p>
                {t('自动更新 · 最近核对')}{' '}
                <time dateTime={report.checkedAt}>
                  {new Date(report.checkedAt).toLocaleTimeString()}
                </time>
              </p>
              {report.rows.map((row) => (
                <StockCostCard
                  paired
                  key={row.symbol}
                  symbol={row.symbol}
                  cost={row.cost}
                  row={row}
                />
              ))}
              {!report.rows.length && (
                <p>{t('暂无已核对的记录。请在电脑持仓简报中核对持股和期权收支。')}</p>
              )}
              {report.truncated && <p>{t('本页仅展示部分结果，请在电脑查看完整记录。')}</p>}
            </>
          )}
        </>
      )}
    </section>
  );
}
