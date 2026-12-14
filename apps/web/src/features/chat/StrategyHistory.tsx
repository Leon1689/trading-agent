import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArenaHistoryResultSchema } from '../../../../../packages/contracts/src/strategy-arena.ts';
import type {
  ArenaRow,
  ArenaHistory,
  ArenaDetail,
} from '../../../../../packages/contracts/src/strategy-arena.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { useI18n } from '../../shared/i18n.tsx';
export function exactMinor(cents: number | string): string {
  const value = BigInt(cents);
  const n = value < 0n ? -value : value;
  return (value < 0n ? '-' : '') + String(n / 100n) + '.' + String(n % 100n).padStart(2, '0');
}
export function StrategyHistory({
  client,
  scopes,
  row,
  select,
  disabled,
}: {
  client: ApiClient;
  scopes: readonly string[];
  row: ArenaRow;
  select: (runId: string) => void;
  disabled: boolean;
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState<ArenaHistory | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function close(): void {
    request.current?.abort();
    setPage(null);
    setPending(false);
    setError(null);
  }
  async function load(offset = 0): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    try {
      const result = await client.write(
        '/api/strategy-research/history',
        {
          strategyId: row.strategyId,
          kind: row.kind,
          allowedScopes: scopes,
          offset,
          limit: 5,
          ...(page ? { expectedSnapshot: page.snapshot } : {}),
        },
        ArenaHistoryResultSchema,
        'POST',
        controller.signal,
      );
      if (
        !controller.signal.aborted &&
        result.strategyId === row.strategyId &&
        result.kind === row.kind
      )
        setPage(result);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setPage(null);
        setError(failure);
      }
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return (
    <div className="arena-history">
      <button
        type="button"
        aria-expanded={page !== null}
        disabled={pending || disabled}
        onClick={() => (page ? close() : void load())}
      >
        {page ? t('收起固定记录') : t('查看同类历史记录')}
      </button>
      <ErrorNotice error={error} />
      {page && (
        <>
          <p>{t('本策略同类记录共 {count} 份，选择一份查看完整区间。', { count: page.total })}</p>
          <ol start={page.offset + 1}>
            {page.rows.map((entry) => (
              <li key={entry.runId}>
                <strong>
                  v{entry.version} · {entry.range.from} — {entry.range.to}
                </strong>
                <p>
                  {entry.createdAt} · {entry.currency ?? t('未知')} · {entry.dataAuthority}
                  {entry.reconciled ? ' · ' + t('记录内收支与持仓已核对') : ''}
                </p>
                <p className="fine-print">
                  {entry.source} · {entry.runId}
                </p>
                <button
                  type="button"
                  disabled={pending || disabled}
                  onClick={() => select(entry.runId)}
                >
                  {t('查看此份记录')}
                </button>
              </li>
            ))}
          </ol>
          {page.total > page.limit && (
            <div className="actions">
              <button
                type="button"
                disabled={disabled || pending || page.offset === 0}
                onClick={() => void load(page.offset - page.limit)}
              >
                {t('上一页')}
              </button>
              <button
                type="button"
                disabled={disabled || pending || page.offset + page.limit >= page.total}
                onClick={() => void load(page.offset + page.limit)}
              >
                {t('下一页')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
export function StrategySettlementDetails({ detail }: { detail: ArenaDetail }): ReactNode {
  const t = useI18n();
  const proof = detail.reconciliation;
  if (!proof) return null;
  const unit = detail.row.currency ?? t('未知');
  const moved = proof.otherCash.reduce((sum, x) => sum + BigInt(x.amountCents), 0n);
  const fees = detail.trades.reduce((sum, x) => sum + BigInt(x.feeCents ?? 0), 0n);
  const opening = proof.balances[0];
  const ending = proof.balances.at(-1);
  if (!opening || !ending) return null;
  return (
    <section className="arena-settlement" aria-label={t('记录内收支与持仓已核对')}>
      <h4>{t('记录内收支与持仓已核对')}</h4>
      <p>
        {proof.sourceRef} · {proof.accountLabel}
      </p>
      <p>{t('仅核对这份记录中的数量、成交、费用与现金，不证明外部来源或投资收益。')}</p>
      <p>
        {t('期初现金')} {exactMinor(opening.cashCents)} {unit} · {t('期末现金')}{' '}
        {exactMinor(ending.cashCents)} {unit}
      </p>
      <p>
        {t('逐笔费用合计')} {exactMinor(fees.toString())} {unit} · {t('其他收支')}{' '}
        {exactMinor(moved.toString())} {unit}
      </p>
      {proof.instruments.map((asset) => (
        <p key={asset.symbol}>
          {asset.symbol} · {asset.assetClass}
          {asset.assetClass === 'OPTION' &&
            ' · ' +
              asset.underlying +
              ' ' +
              asset.expiration +
              ' ' +
              asset.right +
              ' ' +
              asset.strike +
              ' × ' +
              asset.multiplier}
        </p>
      ))}
      {!!proof.otherCash.length && (
        <details>
          <summary>
            {t('其他收支')} · {proof.otherCash.length}
          </summary>
          <ul>
            {proof.otherCash.map((x) => (
              <li key={x.id}>
                {x.date} · {x.id} · {x.kind} · {exactMinor(x.amountCents)} {unit}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
