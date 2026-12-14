import { PortfolioBacktestReportSchema } from '../../../../../../packages/contracts/src/portfolio-backtest-report.ts';
import { document } from '../../../shared/models.ts';

function cell(value: string | number): string {
  let text = String(value);
  if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
/** Export all validated trades, independently of table pagination or display rounding. */
export function backtestTradesCsv(value: unknown, requested: unknown, authority: string): string {
  const report = PortfolioBacktestReportSchema.parse(value);
  const declaration = document(document(requested).seriesDeclaration);
  const range = document(document(requested).range);
  const currency = typeof declaration.currency === 'string' ? declaration.currency : 'UNKNOWN';
  const source =
    typeof declaration.source === 'string' ? declaration.source : 'See task source records';
  const header = [
    'date',
    'symbol',
    'signed_notional',
    'adjusted_synthetic_units',
    'fee',
    'reason',
    'currency_declared_not_verified',
    'data_authority',
    'source',
    'requested_from',
    'requested_to',
    'price_basis',
    'execution_timing',
  ];
  const rows = report.trades.map((trade) =>
    [
      trade.date,
      trade.symbol,
      trade.notional,
      trade.adjustedUnits,
      trade.fee,
      trade.reason,
      currency,
      authority,
      source,
      String(range.from ?? ''),
      String(range.to ?? ''),
      report.assumptions.seriesKind,
      report.assumptions.executionTiming,
    ]
      .map(cell)
      .join(','),
  );
  return [header.map(cell).join(','), ...rows].join('\r\n') + '\r\n';
}
