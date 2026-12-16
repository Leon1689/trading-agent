import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import type { ChatTaskResult } from '../../../../../packages/contracts/src/chat-task-results.ts';
import { readDisplayPreference } from '../../shared/display-preferences.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { useModal } from '../../app/useModal.ts';
import { StockCostCard, StockCostPanel, type StockCostProps } from './StockCostPanel.tsx';
import { PERSONAL_USD_BOOK } from '../../../../../packages/contracts/src/stock-cost-report.ts';

const Ledger = lazy(async () => ({
  default: (await import('./LedgerBindings.tsx')).LedgerBindings,
}));
type StockProps = StockCostProps & { symbol: string };
function CostDialog({
  symbol,
  client,
  accountId,
  close,
}: StockProps & { close: () => void }): ReactNode {
  const t = useI18n();
  const ref = useModal();
  return (
    <dialog
      className="settings-dialog cost-dialog"
      aria-label={t('核对 {symbol} 的持股和期权收支', { symbol })}
      ref={ref}
      onCancel={close}
    >
      <header className="section-heading">
        <h2>
          {symbol} · {t('股票实际成本')}
        </h2>
        <button type="button" onClick={close}>
          {t('返回个股')}
        </button>
      </header>
      <Suspense fallback={<p role="status">{t('正在加载工作区…')}</p>}>
        <Ledger
          client={client}
          hidden={false}
          focus={{ symbol, accountId: accountId || PERSONAL_USD_BOOK }}
        />
      </Suspense>
    </dialog>
  );
}
function BoundWorkspace(props: StockProps): ReactNode {
  const [open, setOpen] = useState(false);
  if (props.hidden) return null;
  return (
    <>
      <StockCostPanel {...props} onManage={() => setOpen(true)} />
      {open && <CostDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}
export function StockCostWorkspace(props: StockProps): ReactNode {
  return (
    <BoundWorkspace
      {...props}
      key={JSON.stringify([props.symbol, props.selectionRevision, props.accountId])}
    />
  );
}
/** Match only a structured, uniquely resolved result. Free text never selects an account or security. */
export function CostForDiscussion({
  results,
  ...props
}: Omit<StockCostProps, 'hidden' | 'symbol'> & { results: readonly ChatTaskResult[] }): ReactNode {
  const [hidden, setHidden] = useState(() => readDisplayPreference('amountsHidden', false));
  useEffect(() => {
    const read = (): void => setHidden(readDisplayPreference('amountsHidden', false));
    window.addEventListener('storage', read);
    return () => window.removeEventListener('storage', read);
  }, []);
  if (hidden) return null;
  const result = results.findLast(
    (row) => row.result.task === 'research_market' || row.result.task === 'assess_position',
  )?.result;
  if (result?.task === 'assess_position' && result.data?.costAnalysis)
    return <StockCostCard symbol={result.data.symbol} cost={result.data.costAnalysis} />;
  const research = result?.task === 'research_market' ? result.data : null;
  const companies = research?.filingReport?.companies;
  const ticker =
    result?.task === 'assess_position'
      ? result.data?.symbol
      : companies?.length === 1
        ? companies[0]?.symbol
        : (research?.ibkrOptions?.query.symbol ??
          research?.publicEvents?.query.company?.symbol ??
          (research?.securities.length === 1 ? research.securities[0]?.symbol : undefined));
  if (typeof ticker !== 'string' || !/^[A-Z0-9][A-Z0-9.\-]{0,23}$/.test(ticker)) return null;
  return <StockCostWorkspace {...props} symbol={ticker} hidden={false} />;
}
