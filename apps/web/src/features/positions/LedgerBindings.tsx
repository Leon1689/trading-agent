import { LongOptions } from './LongOptions.tsx';
import { StockBasis } from './StockBasis.tsx';
import { updateStockCosts } from './StockCostPanel.tsx';
import { PERSONAL_USD_BOOK } from '../../../../../packages/contracts/src/stock-cost-report.ts';
import { LedgerOptionOpen } from './LedgerOptionOpen.tsx';
import { LedgerOptionClose } from './LedgerOptionClose.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { LedgerCorrections } from './LedgerCorrections.tsx';
import { LedgerDelivery } from './LedgerDelivery.tsx';
import { OpeningCoverageEditor } from './OpeningCoverageEditor.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  LedgerBindingReportSchema,
  LedgerBindingResultSchema,
} from '../../../../../packages/contracts/src/ledger-bindings.ts';
import type {
  LedgerBindingReport,
  LedgerBindingRow,
} from '../../../../../packages/contracts/src/ledger-bindings.ts';
import { OpeningCoverageNotice } from './OpeningCoverageNotice.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice, Metric, EmptyState } from '../../shared/ui.tsx';

export function LedgerBindings({
  client,
  hidden,
  focus,
}: {
  client: ApiClient;
  hidden: boolean;
  focus?: { symbol: string; accountId: string };
}): ReactNode {
  const t = useI18n();
  const [data, setData] = useState<LedgerBindingReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [longResult, setLongResult] = useState<'SAVED' | 'BOUND' | 'REVIEW' | null>(null);
  const [deliverySaved, setDeliverySaved] = useState(false);
  const [optionOpenSaved, setOptionOpenSaved] = useState(false);
  const [optionCloseSaved, setOptionCloseSaved] = useState(false);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async (): Promise<void> => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLongResult(null);
    updateStockCosts();
    setData(null);
    setError(null);
    try {
      const result = await client.get(
        '/api/ledger-bindings',
        LedgerBindingReportSchema,
        controller.signal,
      );
      if (!controller.signal.aborted) setData(result);
    } catch (failure) {
      if (!controller.signal.aborted) throw failure;
    }
  }, [client]);
  useEffect(() => {
    void load().catch(setError);
    return () => request.current?.abort();
  }, [load]);
  async function submit(
    event: FormEvent<HTMLFormElement>,
    row: LedgerBindingRow,
    unbind = false,
  ): Promise<void> {
    event.preventDefault();
    if (!data) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      if (form.get('humanReviewed') !== 'on')
        throw new UiInputError('请本人核对账户归属后再确认。');
      const revision = {
        ledgerRevision: data.ledgerRevision,
        expectedBindingRevision: row.bindingRevision,
      };
      if (unbind)
        await client.write(
          `/api/human/ledger-bindings/${encodeURIComponent(row.symbol)}/unbind`,
          revision,
          LedgerBindingResultSchema,
        );
      else
        await client.write(
          '/api/human/ledger-bindings',
          {
            ...revision,
            symbol: row.symbol,
            accountId: String(form.get('accountId') ?? ''),
            currency: String(form.get('currency') ?? '')
              .trim()
              .toUpperCase(),
          },
          LedgerBindingResultSchema,
        );
      await load();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  const focusedRow = focus ? data?.rows.find((row) => row.symbol === focus.symbol) : null;
  const unavailable = !!(
    focus &&
    data &&
    (!data.allowedAccountIds.includes(focus.accountId) ||
      (focusedRow?.binding && focusedRow.binding.accountId !== focus.accountId))
  );
  if (unavailable) return <p role="status">{t('请在持仓简报中核对账户归属后再查看该股票。')}</p>;
  return (
    <section className="panel" aria-label={t('人工核对账本账户归属')}>
      <header className="section-heading">
        <h3>{t('人工核对 Wheel 账本账户归属')}</h3>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void load().catch(setError);
          }}
        >
          {t('刷新账本版本')}
        </button>
      </header>
      <p className="fine-print">
        {t(
          '账本 N/P/Q 的账户归属只能由你确认；模型、相同股票代码和券商成本都不能替代。关联不修改成本、不写入成交、不提交订单。账本变化后需要重新核对。',
        )}
      </p>
      <ErrorNotice error={error} />
      {data && !hidden && !focusedRow && (
        <StockBasis
          initialSymbol={focus?.symbol}
          client={client}
          revision={data.ledgerRevision}
          onSaved={load}
        />
      )}
      {data?.allowedAccountIds.includes(PERSONAL_USD_BOOK) && (
        <p>{t('PERSONAL-USD 只表示本机个人账本，没有连接券商。')}</p>
      )}
      {longResult && (
        <p role={longResult === 'REVIEW' ? 'alert' : 'status'}>
          {longResult === 'BOUND'
            ? t('回单已记录并确认归属，个人成本已更新。')
            : longResult === 'REVIEW'
              ? t('回单已记录，归属尚未核实。请刷新并检查账本，避免重复记录。')
              : t('回单已记录。请核对新账本版本的账户归属。')}
        </p>
      )}
      {optionOpenSaved && <p role="status">{t('实际开仓已记录。')}</p>}
      {optionCloseSaved && (
        <p role="status">{t('实际买回已记录。请重新核对当前账本的账户归属与剩余义务。')}</p>
      )}
      {deliverySaved && (
        <p role="status">
          {t('实际交割已记录，N/P/Q和来源审计已保存。请重新核对当前账本的账户归属及券商现金。')}
        </p>
      )}
      {data?.rows.length === 0 && (
        <EmptyState title={t('尚无可关联的账本持仓')}>
          {t('先在现有账本中记录已核对的 N/P/Q；这里不会创建示例记录。')}
        </EmptyState>
      )}
      {data?.rows
        .filter((row) => !focus || row.symbol === focus.symbol)
        .map((row) => (
          <article
            className="record-detail"
            key={`${row.symbol}-${row.bindingRevision}-${data.ledgerRevision}`}
          >
            <h4>
              {row.symbol} ·{' '}
              {row.status === 'BOUND'
                ? t('已人工关联')
                : row.status === 'STALE'
                  ? t('账本已变化，需重新核对')
                  : t('未关联')}
            </h4>
            <dl className="metrics">
              <Metric label={t('N · 名义成本')} value={row.nominalCost} hidden={hidden} />
              <Metric label={t('P · 已确认净权利金')} value={row.netPremium} hidden={hidden} />
              <Metric label={t('Q · 股数')} value={row.shares} hidden={hidden} />
            </dl>
            <OpeningCoverageNotice
              coverage={row.openingCoverage}
              audit={row.openingCoverageAudit}
              hidden={hidden}
            />
            <LedgerCorrections client={client} symbol={row.symbol} hidden={hidden} onSaved={load} />
            {!hidden && row.status === 'BOUND' && row.binding?.currency === 'USD' && (
              <LongOptions
                symbol={row.symbol}
                client={client}
                accountId={row.binding.accountId}
                revision={data.ledgerRevision}
                bindingRevision={row.bindingRevision}
                onSaved={async (result) => {
                  try {
                    await load();
                  } catch (e) {
                    setError(e);
                  } finally {
                    setLongResult(result);
                  }
                }}
              />
            )}
            <LedgerOptionOpen
              client={client}
              symbol={row.symbol}
              hidden={hidden}
              accountId={row.binding?.accountId ?? null}
              bindingRevision={row.bindingRevision}
              ready={row.status === 'BOUND' && row.binding?.currency === 'USD'}
              onSaved={async () => {
                setOptionOpenSaved(true);
                await load();
              }}
            />
            <LedgerOptionClose
              client={client}
              symbol={row.symbol}
              hidden={hidden}
              accountId={row.binding?.accountId ?? null}
              bindingRevision={row.bindingRevision}
              ready={row.status === 'BOUND' && row.binding?.currency === 'USD'}
              onSaved={async () => {
                setOptionCloseSaved(true);
                await load();
              }}
            />
            <LedgerDelivery
              client={client}
              symbol={row.symbol}
              hidden={hidden}
              accountId={row.binding?.accountId ?? null}
              bindingRevision={row.bindingRevision}
              ready={row.status === 'BOUND' && row.binding?.currency === 'USD'}
              onSaved={async () => {
                setDeliverySaved(true);
                await load();
              }}
            />
            <OpeningCoverageEditor
              client={client}
              symbol={row.symbol}
              revision={data.ledgerRevision}
              coverage={row.openingCoverage}
              hidden={hidden}
              onSaved={load}
            />
            <form
              onSubmit={(event) => {
                void submit(event, row);
              }}
            >
              <p>
                {t(
                  '核对并关联后，本机持仓页和对应个股的对话旁会自动显示个人成本，不会因此把账本传给模型。',
                )}
              </p>
              <div className="form-grid">
                <label>
                  {t('所属账户')}
                  <select name="accountId" defaultValue={row.binding?.accountId ?? ''} required>
                    <option value="">{t('请明确选择账户')}</option>
                    {data.allowedAccountIds
                      .filter((id) => !focus || id === focus.accountId)
                      .map((id) => (
                        <option key={id} value={id}>
                          {id}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  {t('账本金额币种')}
                  <input
                    name="currency"
                    defaultValue={
                      row.binding?.currency ??
                      (data.allowedAccountIds.includes(PERSONAL_USD_BOOK) ? 'USD' : '')
                    }
                    required
                    pattern="[A-Za-z]{3}"
                    maxLength={3}
                  />
                </label>
              </div>
              <label className="check">
                <input name="humanReviewed" type="checkbox" required />
                {t('我已核对这一版本账本的账户、币种和 N/P/Q；这不是下单确认')}
              </label>
              <button type="submit" disabled={busy || !data.allowedAccountIds.length}>
                {row.status === 'STALE' ? t('确认新账本版本的归属') : t('人工确认账本归属')}
              </button>
            </form>
            {row.binding && (
              <details>
                <summary>{t('显式取消此账户关联')}</summary>
                <form
                  onSubmit={(event) => {
                    void submit(event, row, true);
                  }}
                >
                  <p>
                    {t('取消后，该持仓会回到未绑定状态，需要重新确认才能用于账户级 Wheel 分析。')}
                  </p>
                  <label className="check">
                    <input name="humanReviewed" type="checkbox" required />
                    {t('我明确取消 {symbol} 与 {account} 的归属关联', {
                      symbol: row.symbol,
                      account: row.binding.accountId,
                    })}
                  </label>
                  <button type="submit" disabled={busy}>
                    {t('取消账户关联')}
                  </button>
                </form>
              </details>
            )}
          </article>
        ))}
    </section>
  );
}
