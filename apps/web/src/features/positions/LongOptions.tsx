import { LedgerBindingResultSchema } from '../../../../../packages/contracts/src/ledger-bindings.ts';
import { useEffect, useState, useRef, type FormEvent, type ReactNode } from 'react';
import {
  LongOptionInputSchema,
  LongOptionContextSchema,
  LongOptionPreviewSchema,
  LongOptionResultSchema,
  type LongOptionContext,
  type LongOptionPreview,
} from '../../../../../packages/contracts/src/long-options.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { correctionCents } from './ledger-correction-input.ts';
import { ledgerCents } from './OpeningCoverageEditor.tsx';
const endpoint = '/api/human/long-options/';
const labels = { BUY_OPEN: '买入开仓', SELL_CLOSE: '卖出平仓', EXPIRE: '无价值到期' } as const;

interface Props {
  client: ApiClient;
  symbol: string;
  revision: number;
  bindingRevision: number;
  accountId: string;
  onSaved(result: 'SAVED' | 'BOUND' | 'REVIEW'): Promise<void>;
}
export function LongOptions(props: Props): ReactNode {
  const t = useI18n();
  const [allowed, setAllowed] = useState(false);
  return (
    <details className="long-options">
      <summary>{t('买入的期权 · 开仓、平仓和到期')}</summary>
      <p>
        {t(
          '按成交回单填写整笔美元金额，不乘合约乘数。买入时扣除支出，卖出时计入收入，未平仓市值不计入。',
        )}
      </p>
      <label className="check">
        <input type="checkbox" checked={allowed} onChange={(e) => setAllowed(e.target.checked)} />
        {t('允许本次读取个人账本和核对账户 {account} 的归属；这不是交易授权', {
          account: props.accountId,
        })}
      </label>
      {allowed && <Editor {...props} />}
    </details>
  );
}
function Editor({
  client,
  symbol,
  accountId,
  revision,
  bindingRevision,
  onSaved,
}: Props): ReactNode {
  const t = useI18n();
  const [records, setRecords] = useState<LongOptionContext | null>(null);
  const [offset, setOffset] = useState(0);
  const [preview, setPreview] = useState<LongOptionPreview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [expiry, setExpiry] = useState(false);
  const access = {
    accountId,
    expectedBindingRevision: bindingRevision,
    allowedScopes: ['ledger', 'broker'],
  };
  useEffect(() => {
    const control = new AbortController();
    setRecords(null);
    setPreview(null);
    setError(null);
    void client
      .write(
        endpoint + 'context',
        {
          accountId,
          expectedBindingRevision: bindingRevision,
          allowedScopes: ['ledger', 'broker'],
          input: { symbol, offset, limit: 20 },
        },
        LongOptionContextSchema,
        'POST',
        control.signal,
      )
      .then((value) => {
        if (control.signal.aborted) return;
        if (
          value.symbol !== symbol ||
          value.revision !== revision ||
          value.receipts.some((row) => row.symbol !== symbol || row.source.accountId !== accountId)
        )
          throw new UiInputError('请先核对账本版本和来源账户。');
        setRecords(value);
      })
      .catch((err) => {
        if (!control.signal.aborted) setError(err);
      });
    return () => control.abort();
  }, [accountId, bindingRevision, client, offset, revision, symbol]);
  async function submit(e: FormEvent<HTMLFormElement>, saving: boolean): Promise<void> {
    e.preventDefault();
    if (lock.current || !records) return;
    const form = new FormData(e.currentTarget);
    const value = (key: string): string => String(form.get(key) ?? '').trim();
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      if (saving) {
        if (!preview || value('longReviewed') !== 'on' || value('longActual') !== 'on') return;
        const saved = await client.write(
          endpoint + 'save',
          {
            ...access,
            input: {
              ...preview.input,
              humanReviewed: true,
              actualReceiptConfirmed: true,
              digest: preview.digest,
            },
          },
          LongOptionResultSchema,
        );
        setPreview(null);
        // Optional, separate human confirmation covers only the reviewed next version.
        // A failed mapping must never re-post an already recorded receipt.
        if (value('longReconfirm') === 'on') {
          let bound = false;
          if (
            saved.symbol === symbol &&
            saved.previewDigest === preview.digest &&
            saved.revision === revision + 1
          ) {
            try {
              const confirmation = await client.write(
                '/api/human/ledger-bindings',
                {
                  symbol,
                  accountId,
                  currency: 'USD',
                  ledgerRevision: saved.revision,
                  expectedBindingRevision: bindingRevision,
                },
                LedgerBindingResultSchema,
              );
              bound =
                confirmation.status === 'BOUND' &&
                confirmation.binding?.accountId === accountId &&
                confirmation.symbol === symbol &&
                confirmation.binding.ledgerRevision === saved.revision;
            } catch {
              // Restore the saved version from server and surface the partial outcome below.
            }
          }
          await onSaved(bound ? 'BOUND' : 'REVIEW');
        } else await onSaved('SAVED');
      } else {
        setPreview(null);
        if (!/^[1-9]\d{0,6}$/.test(value('longContracts')))
          throw new UiInputError('张数须为正整数。');
        const input = LongOptionInputSchema.safeParse({
          revision,
          bindingRevision,
          symbol,
          side: value('longSide'),
          contractRef: value('longContract'),
          contracts: Number(value('longContracts')),
          grossCents: correctionCents(value('longTotal')),
          feesCents: correctionCents(value('longFees')),
          asOf: value('longDate'),
          source: {
            kind: 'HUMAN_RECONCILED',
            accountId,
            eventId: value('longEvent'),
            sourceRef: value('longSource'),
          },
        });
        if (!input.success)
          throw new UiInputError('请核对代码、股数、日期和美元总额，金额最多两位小数。');
        const result = await client.write(
          endpoint + 'preview',
          { ...access, input: input.data },
          LongOptionPreviewSchema,
        );
        if (JSON.stringify(result.input) !== JSON.stringify(input.data))
          throw new UiInputError('请先核对账本版本和来源账户。');
        setPreview(result);
      }
    } catch (err) {
      setError(err);
      setPreview(null);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section aria-label={t('期权收支明细')}>
      <ErrorNotice error={error} />
      {records && (
        <>
          {records.receipts.map((row) => (
            <p key={row.source.eventId}>
              {row.asOf} · {t(labels[row.side])} · {row.contractRef} × {row.contracts} · USD{' '}
              {ledgerCents(row.grossCents)} · {t('手续费')} {ledgerCents(row.feesCents)} ·{' '}
              {row.source.eventId}
            </p>
          ))}
          {offset > 0 && (
            <button type="button" disabled={busy} onClick={() => setOffset(offset - 20)}>
              {t('上一页')}
            </button>
          )}
          {records.nextOffset !== null && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setOffset(records.nextOffset ?? 0)}
            >
              {t('下一页')}
            </button>
          )}
          <form onSubmit={(e) => void submit(e, false)} onChange={() => setPreview(null)}>
            <fieldset className="form-grid" disabled={busy}>
              <label>
                {t('收支类型')}
                <select
                  required
                  name="longSide"
                  defaultValue=""
                  onChange={(e) => setExpiry(e.target.value === 'EXPIRE')}
                >
                  <option value="">{t('请选择')}</option>
                  {Object.entries(labels).map(([key, title]) => (
                    <option key={key} value={key}>
                      {t(title)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('合约唯一标识，平仓时与开仓一致')}
                <input name="longContract" required maxLength={300} />
              </label>
              <label>
                {t('成交或到期日期')}
                <input type="date" name="longDate" required />
              </label>
              <label>
                {t('期权张数')}
                <input name="longContracts" required inputMode="numeric" />
              </label>
              <label>
                {t('整笔金额，不含手续费')} · USD
                <input
                  key={'total' + String(expiry)}
                  name="longTotal"
                  required
                  inputMode="decimal"
                  readOnly={expiry}
                  defaultValue={expiry ? '0' : ''}
                />
              </label>
              <label>
                {t('手续费')} · USD
                <input
                  key={'fees' + String(expiry)}
                  name="longFees"
                  required
                  inputMode="decimal"
                  readOnly={expiry}
                  defaultValue={expiry ? '0' : ''}
                />
              </label>
              <label>
                {t('回单事件编号')}
                <input name="longEvent" maxLength={160} required />
              </label>
              <label>
                {t('核对依据')}
                <input name="longSource" maxLength={500} required />
              </label>
            </fieldset>
            <button type="submit" disabled={busy}>
              {t('预览期权收支')}
            </button>
          </form>
          {preview && (
            <form onSubmit={(e) => void submit(e, true)} key={preview.digest}>
              <p>
                {symbol} · {t(labels[preview.input.side])} · {preview.input.asOf} ·{' '}
                {preview.input.contractRef} × {preview.input.contracts} ·{' '}
                {preview.input.source.eventId}
              </p>
              <p>
                {t('本笔净现金流')} USD {ledgerCents(preview.cash.netOptionCashCents)} ·{' '}
                {t('累计净期权收入')} {ledgerCents(preview.before.netOptionCashCents)} →{' '}
                {ledgerCents(preview.after.netOptionCashCents)} · {t('剩余张数')}{' '}
                {preview.contractsRemaining}
              </p>
              <label className="check">
                <input type="checkbox" name="longActual" required />
                {t('已发生并有回单，未将估值或浮动盈亏入账。')}
              </label>
              <label className="check">
                <input type="checkbox" name="longReviewed" required />
                {t('我已核对合约、账户、日期、费用和净额。')}
              </label>
              {preview.after.shares !== null && preview.after.nominalCostCents !== null && (
                <>
                  <p>
                    {accountId} · {symbol} · USD · {t('账本版本')} {revision + 1} · N{' '}
                    {ledgerCents(preview.after.nominalCostCents)} · P{' '}
                    {ledgerCents(preview.after.netOptionCashCents)} · Q {preview.after.shares}
                  </p>
                  <label className="check">
                    <input type="checkbox" name="longReconfirm" />
                    {t(
                      '同时确认上方新版本的账户、币种和持股数据，保存后更新个人成本。仅限这一笔。',
                    )}
                  </label>
                </>
              )}
              <button disabled={busy} type="submit">
                {t('确认记录期权收支')}
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
