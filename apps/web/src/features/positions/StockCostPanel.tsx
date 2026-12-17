import { useEffect, useState, type ReactNode } from 'react';
import {
  StockCostReportSchema,
  type StockCostReport,
} from '../../../../../packages/contracts/src/stock-cost-report.ts';
import { StockCostCard } from './StockCostCard.tsx';
export { StockCostCard, CostBreakdown } from './StockCostCard.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';

export const refreshStockCost = 'trading-local-cost-changed';
export function updateStockCosts(): void {
  window.dispatchEvent(new Event(refreshStockCost));
}
export interface StockCostProps {
  client: ApiClient;
  accountId: string;
  selectionRevision: number;
  symbol?: string;
  snapshotId?: string;
  hidden: boolean;
  onManage?: () => void;
  updated?: number;
}
export function StockCostPanel({ hidden, ...props }: StockCostProps): ReactNode {
  if (hidden) return null;
  return (
    <VisibleCosts
      {...props}
      key={JSON.stringify([
        props.accountId,
        props.selectionRevision,
        props.symbol,
        props.snapshotId,
      ])}
    />
  );
}
function VisibleCosts({
  client,
  accountId,
  selectionRevision,
  symbol,
  snapshotId,
  onManage,
  updated,
}: Omit<StockCostProps, 'hidden'>): ReactNode {
  const t = useI18n();
  const [report, setReport] = useState<StockCostReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let controller: AbortController | undefined;
    const load = (): void => {
      controller?.abort();
      if (document.hidden) return;
      controller = new AbortController();
      const { signal } = controller;
      void client
        .write(
          '/api/human/stock-costs/view',
          {
            selection: { accountId: accountId || null, revision: selectionRevision },
            allowedScopes: accountId ? ['ledger', 'broker'] : ['ledger'],
            ...(symbol ? { symbol } : {}),
            ...(snapshotId && accountId ? { snapshotId } : {}),
          },
          StockCostReportSchema,
          'POST',
          signal,
        )
        .then((value) => {
          if (signal.aborted) return;
          if (
            value.selection.accountId !== (accountId || null) ||
            value.selection.revision !== selectionRevision ||
            (symbol && value.rows.some((row) => row.symbol !== symbol))
          ) {
            setReport(null);
            return;
          }
          setError(null);
          setReport(value);
        })
        .catch((failure) => {
          if (!signal.aborted) {
            setReport(null);
            setError(failure);
          }
        });
    };
    const changed = (): void => {
      setReport(null);
      load();
    };
    load();
    window.addEventListener(refreshStockCost, changed);
    document.addEventListener('visibilitychange', changed);
    window.addEventListener('focus', load);
    const timer = window.setInterval(load, 45000);
    return () => {
      controller?.abort();
      window.clearInterval(timer);
      window.removeEventListener(refreshStockCost, changed);
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', changed);
    };
  }, [client, accountId, selectionRevision, symbol, snapshotId, updated]);
  if (symbol && !report && !error) return null;
  return (
    <section className="stock-cost-panel" aria-label={t('股票实际成本')}>
      {!symbol && (
        <header className="section-heading">
          <h3>{t('股票实际成本')}</h3>
          {onManage && (
            <button type="button" onClick={onManage}>
              {t('管理持股和期权收支')}
            </button>
          )}
        </header>
      )}
      <ErrorNotice error={error} />
      {symbol && report && (
        <div className="stock-cost-link">
          {report.scope === 'NOT_SELECTED' ? (
            <span>{t('选定账户后显示已确认的个人成本和本地保存的券商快照。')}</span>
          ) : (
            <>
              {!report.rows.length && (
                <span>{t('尚无 {symbol} 可显示的个人成本。', { symbol })}</span>
              )}
              {onManage && (
                <button type="button" onClick={onManage}>
                  {t('核对 {symbol} 的持股和期权收支', { symbol })}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {report && !report.rows.length && !symbol && (
        <p>
          {report.scope === 'NOT_SELECTED'
            ? t('选定账户后显示已确认的个人成本和本地保存的券商快照。')
            : t('先核对一次持股和期权收支。以后查看这只股票时，系统会自动重算每股成本。')}
        </p>
      )}
      {report?.rows.map((row) => (
        <StockCostCard key={row.symbol} symbol={row.symbol} cost={row.cost} row={row} />
      ))}
    </section>
  );
}
