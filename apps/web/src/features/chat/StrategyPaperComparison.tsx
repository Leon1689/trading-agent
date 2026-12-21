import { PaperCloseReview } from './PaperCloseReview.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { isIbkrPaperAccountId } from '../../../../../packages/contracts/src/account-id.ts';
import { ArenaDetailResultSchema } from '../../../../../packages/contracts/src/strategy-arena.ts';
import type { ArenaDetail } from '../../../../../packages/contracts/src/strategy-arena.ts';
import type { PaperCheckResult } from '../../../../../packages/contracts/src/strategy-paper-check.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';

interface Props {
  client: ApiClient;
  detail: ArenaDetail;
  accountId?: string;
  selectionRevision?: number;
  scopes: readonly string[];
}
const reasons = {
  MISSING: '快照未见',
  AMBIGUOUS: '编号冲突',
  OTHER_STRATEGY_VERSION: '其他可见策略版本也引用这笔成交，归属待核',
  INCOMPLETE: '证据不足',
  INSTRUMENT: '标的或合约不同',
  SIDE: '方向不同',
  DATE: 'UTC 日期不同',
  QUANTITY: '成交数量不同',
  CURRENCY: '币种不同',
  PRICE: '成交价不同',
  COMMISSION: '手续费不同',
} as const;

export function StrategyPaperComparison({
  client,
  detail,
  accountId,
  selectionRevision,
  scopes,
}: Props): ReactNode {
  const t = useI18n();
  const [check, setCheck] = useState<PaperCheckResult | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const { row, range, reconciliation } = detail;
  if (
    row.kind !== 'SIMULATION' ||
    row.currency !== 'USD' ||
    row.dataAuthority !== 'USER_IMPORTED_RECORDS' ||
    !reconciliation ||
    !isIbkrPaperAccountId(reconciliation.accountLabel)
  )
    return null;
  if (
    !accountId ||
    accountId !== reconciliation.accountLabel ||
    !selectionRevision ||
    !['broker', 'portfolio', 'compute'].every((scope) => scopes.includes(scope))
  )
    return (
      <p className="fine-print">
        {t('选中对应的 PAPER 账户并允许只读账户、私人研究和计算后，可核对日结单和成交。')}
      </p>
    );
  async function compare(includeHistory = false): Promise<void> {
    if (!accountId || !selectionRevision || (includeHistory && !check)) return;
    const anchor =
      includeHistory && check
        ? { snapshotId: check.snapshotId, snapshotRevision: check.snapshotRevision }
        : undefined;
    const paperCheck = { accountId, selectionRevision, ...(anchor ? { history: anchor } : {}) };
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setProblem(null);
    setCheck(null);
    try {
      const result = await client.write(
        '/api/strategy-research/detail',
        {
          strategyId: row.strategyId,
          runId: row.runId,
          range,
          allowedScopes: scopes,
          paperCheck,
        },
        ArenaDetailResultSchema,
        'POST',
        signal,
      );
      if (signal.aborted) return;
      const evidence = result.paperCheck;
      if (
        !evidence ||
        evidence.accountId !== accountId ||
        Boolean(evidence.history) !== includeHistory ||
        (anchor &&
          (evidence.snapshotId !== anchor.snapshotId ||
            evidence.snapshotRevision !== anchor.snapshotRevision)) ||
        evidence.selectionRevision !== selectionRevision ||
        result.row.runId !== row.runId ||
        result.row.strategyId !== row.strategyId ||
        result.row.kind !== row.kind ||
        result.row.versionId !== row.versionId ||
        result.row.version !== row.version ||
        result.reconciliation?.sourceRef !== reconciliation?.sourceRef ||
        result.row.dataAuthority !== row.dataAuthority ||
        result.reconciliation?.accountLabel !== accountId ||
        result.range.from !== range.from ||
        result.range.to !== range.to ||
        evidence.total !== detail.trades.length ||
        result.trades.length !== detail.trades.length ||
        result.trades.some((x, i) => {
          const original = detail.trades[i];
          return (
            !original ||
            x.executionId !== original.executionId ||
            x.date !== original.date ||
            x.symbol !== original.symbol ||
            x.quantity !== original.quantity ||
            x.unit !== original.unit ||
            x.priceCents !== original.priceCents ||
            x.feeCents !== original.feeCents
          );
        })
      )
        throw new Error(t('核对结果已失效，请重新打开记录。'));
      setCheck(evidence);
    } catch (error) {
      if (!signal.aborted) setProblem(error);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  return (
    <>
      {detail.trades.length > 0 && (
        <section className="paper-comparison" aria-label={t('成交核对')} aria-busy={busy}>
          <button type="button" onClick={() => void compare()} disabled={busy}>
            {busy ? t('正在核对成交…') : t('核对已保存的 IBKR PAPER 成交')}
          </button>
          <ErrorNotice error={problem} />
          <div role="status">
            {check && (
              <>
                <p>
                  <strong>
                    {t('已核对一致 {matched} / {total} 笔', {
                      matched: check.matched,
                      total: check.total,
                    })}
                  </strong>
                  {' · '}
                  {t('快照未见')} {check.missing} · {t('字段不同')} {check.different} ·{' '}
                  {t('证据不足')} {check.incomplete} · {t('编号冲突')} {check.ambiguous}
                </p>
                {check.history ? (
                  <div className="fine-print">
                    <p>
                      {t('已核对 {count} 份本机快照。仅在较早快照中匹配 {earlier} 笔。', {
                        count: check.history.snapshots,
                        earlier: check.history.onlyEarlier,
                      })}
                    </p>
                    <p>
                      {t('快照接收时间')}{' '}
                      <time dateTime={check.history.oldestReceivedAt}>
                        {check.history.oldestReceivedAt}
                      </time>{' '}
                      – <time dateTime={check.receivedAt}>{check.receivedAt}</time>
                    </p>
                    <p>
                      {t('只核对已保存的成交，无法证明历史完整、策略归属或委托终态。收益不变。')}
                    </p>
                  </div>
                ) : (
                  <>
                    <p className="fine-print">
                      {t('快照')} <time dateTime={check.receivedAt}>{check.receivedAt}</time>
                      {' · '}
                      {t('只比对近期成交，不证明完整历史或策略归属。收益不变。')}
                    </p>
                    <button type="button" disabled={busy} onClick={() => void compare(true)}>
                      {t('对照本机历史快照')}
                    </button>
                    <p className="fine-print">
                      {t('在最近 200 份本机快照中查找同一账户的成交。不会请求券商或修改账本。')}
                    </p>
                  </>
                )}
                {check.exceptions.length > 0 && (
                  <details>
                    <summary>{t('查看差异（最多 20 笔）')}</summary>
                    <ul>
                      {check.exceptions.map((item) => (
                        <li key={item.executionId}>
                          <bdi>{item.executionId}</bdi> · {t(reasons[item.reason])}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}
          </div>
        </section>
      )}
      <PaperCloseReview
        accountId={accountId}
        selectionRevision={selectionRevision}
        client={client}
        scopes={scopes}
        detail={detail}
      />
    </>
  );
}
