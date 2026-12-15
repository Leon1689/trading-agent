import { isIbkrPaperAccountId } from '../../../../../packages/contracts/src/account-id.ts';
import { useState, useRef, useEffect, useCallback } from 'react';
import type { ReactNode } from 'react';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { onBrokerReadChange } from '../../shared/broker-read-events.ts';
import { conversionActions } from '../../shared/conversion-notices.ts';
import {
  ConversionStatusSchema,
  ConversionChallengeSchema,
  ConversionReleasedSchema,
} from '../../../../../packages/contracts/src/paper-conversion.ts';
import type {
  ConversionStatus,
  ConversionChallenge,
  ConversionAction,
} from '../../../../../packages/contracts/src/paper-conversion.ts';
import { budgetMinor } from './execution-budget-input.ts';
import { ConversionHistory, ConversionReview } from './ConversionReview.tsx';
type Props = { accountId: string; selectionRevision: number; client: ApiClient };
const changed = (): UiInputError => new UiInputError('换汇依据已变化，请刷新状态后重新预览。');
function reference(
  c: ConversionChallenge,
): Pick<ConversionChallenge, 'accountId' | 'selectionRevision' | 'revision' | 'challengeId'> {
  const { accountId, selectionRevision, revision, challengeId } = c;
  return { accountId, selectionRevision, revision, challengeId };
}
export function PaperConversion({ client, accountId, selectionRevision }: Props): ReactNode {
  const t = useI18n();
  const [granted, enable] = useState(false);
  const [busy, lock] = useState(false);
  const [error, fail] = useState<unknown>(null);
  const [target, select] = useState('');
  const [amount, change] = useState('');
  const [info, show] = useState<ConversionStatus | null>(null);
  const [card, present] = useState<ConversionChallenge | null>(null);
  const [checked, accept] = useState(false);
  const current = useRef<AbortController | null>(null);
  const pending = useRef<ConversionChallenge | null>(null);
  const valid = isIbkrPaperAccountId(accountId) && selectionRevision > 0;
  const bound = {
    accountId,
    selectionRevision,
    allowedScopes: ['market', 'broker', 'portfolio', 'trade', 'compute'],
  };
  const matches = (row: ConversionStatus | ConversionChallenge): boolean =>
    row.accountId === accountId && row.selectionRevision === selectionRevision;
  const discard = useCallback(() => {
    const v = pending.current;
    if (!v) return;
    pending.current = null;
    void client
      .write('/api/human/conversions/release', reference(v), ConversionReleasedSchema)
      .catch(() => {});
  }, [client]);
  const forget = useCallback(() => {
    current.current?.abort();
    current.current = null;
    discard();
    show(null);
    present(null);
    accept(false);
    fail(null);
    lock(false);
    change('');
    select('');
  }, [discard]);
  const close = useCallback(() => {
    forget();
    enable(false);
  }, [forget]);
  useEffect(() => {
    const remove = onBrokerReadChange(close);
    window.addEventListener('pagehide', close);
    return () => {
      remove();
      window.removeEventListener('pagehide', close);
      current.current?.abort();
      discard();
    };
  }, [close, discard]);
  useEffect(() => {
    if (!card) return;
    const timer = window.setTimeout(
      () => {
        if (pending.current !== card) return;
        forget();
        fail(new UiInputError('换汇核对已过期，请重新预览。'));
      },
      Math.max(0, Date.parse(card.expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [card, forget]);
  async function run(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (!valid || !granted || current.current) return;
    const c = new AbortController();
    current.current = c;
    lock(true);
    fail(null);
    try {
      await work(c.signal);
    } catch (e) {
      if (!c.signal.aborted) fail(e);
    } finally {
      if (current.current === c) {
        current.current = null;
        lock(false);
      }
    }
  }
  function status(query = false): void {
    void run(async (signal) => {
      if (card || (query && !info?.canQuery)) return;
      const old = info;
      show(null);
      change('');
      select('');
      const s = await client.write(
        query ? '/api/human/conversions/reconcile' : '/api/human/conversions/status',
        query
          ? { ...bound, revision: old?.revision, conversionId: old?.latest?.conversionId }
          : bound,
        ConversionStatusSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      if (
        !matches(s) ||
        (query &&
          (!old ||
            s.revision !== old.revision + 1 ||
            s.latest?.conversionId !== old.latest?.conversionId))
      )
        throw changed();
      show(s);
    });
  }
  function review(action: ConversionAction): void {
    void run(async (signal) => {
      if (!info || card) return;
      const debitMinor = action === 'CONVERT' ? budgetMinor(amount) : null;
      if (debitMinor !== null && (!Number(debitMinor) || debitMinor.length > 13))
        throw new UiInputError(
          '换汇金额应为正数，最多两位小数，且预计到账不能小于一个最小显示单位。',
        );
      const data = {
        ...bound,
        action,
        revision: info.revision,
        ...(action === 'CONVERT'
          ? { source: 'USD', target, debitMinor }
          : { conversionId: info.latest?.conversionId }),
      };
      const result = await client.write(
        '/api/human/conversions/review',
        data,
        ConversionChallengeSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      const terms = result.basis.estimate.instrument;
      if (
        !matches(result) ||
        result.revision !== info.revision ||
        result.action !== action ||
        (action === 'CONVERT'
          ? terms.target !== target || terms.debitMinor !== debitMinor
          : info.latest?.conversionId !== result.conversionId ||
            info.latest?.clientOrderId !== result.clientOrderId ||
            info.latest.orderId !== result.orderId)
      )
        throw changed();
      pending.current = result;
      present(result);
      accept(false);
    });
  }
  function confirm(): void {
    void run(async (signal) => {
      if (!checked || !card || pending.current !== card) return;
      if (Date.parse(card.expiresAt) <= Date.now())
        throw new UiInputError('换汇核对已过期，请重新预览。');
      pending.current = null;
      accept(false);
      present(null);
      show(null);
      select('');
      change('');
      const s = await client.write(
        '/api/human/conversions/confirm',
        { ...bound, ...reference(card), humanConfirmed: true, acknowledgeMarket: true },
        ConversionStatusSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      if (
        !matches(s) ||
        s.revision !== card.revision + 2 ||
        s.latest?.conversionId !== card.conversionId ||
        s.latest.clientOrderId !== card.clientOrderId
      )
        throw changed();
      show(s);
    });
  }
  const verdict = (action: ConversionAction): ReactNode => (
    <button type="button" disabled={busy} onClick={() => review(action)}>
      {t(conversionActions[action])}
    </button>
  );
  return (
    <details
      data-conversion=""
      aria-busy={busy}
      onToggle={(e) => {
        if (!e.currentTarget.open) close();
      }}
    >
      <summary data-feature-target="conversion">{t('PAPER 换汇')}</summary>
      {!valid ? (
        <p>{t('在持仓简报选中一个 DU 模拟账户后，再核对换汇。')}</p>
      ) : (
        <>
          <p>
            <strong>IBKR PAPER · {accountId}</strong>
          </p>
          <p>{t('先读本地记录。请求预览或查询时才访问模拟网关。')}</p>
          <label className="check">
            <input
              name="conversionAccess"
              type="checkbox"
              checked={granted}
              onChange={(e) => {
                if (e.target.checked) enable(true);
                else close();
              }}
            />
            {t('允许核对这个账户的换汇记录、行情、余额、持仓、订单与试算。')}
          </label>
          <ErrorNotice error={error} />
          {!card && (
            <>
              <button type="button" disabled={!granted || busy} onClick={() => status()}>
                {t('读取换汇状态')}
              </button>
              {info && (
                <>
                  <ConversionHistory info={info} />
                  {info.canConvert && info.limit && (
                    <>
                      <label>
                        {t('换入币种')}
                        <select
                          name="conversionTarget"
                          value={target}
                          disabled={busy}
                          onChange={(e) => select(e.target.value)}
                        >
                          <option value="">—</option>
                          {info.limit.targets.map((x) => (
                            <option value={x} key={x}>
                              {x}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {t('换出金额 / USD')}
                        <input
                          name="conversionAmount"
                          inputMode="decimal"
                          value={amount}
                          disabled={busy}
                          onChange={(e) => change(e.target.value)}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy || !target || !amount.trim()}
                        onClick={() => review('CONVERT')}
                      >
                        {t('请求换汇预览')}
                      </button>
                    </>
                  )}
                  <div className="actions">
                    {info.canAccept && verdict('ACCEPT')}
                    {info.canDecline && verdict('DECLINE')}
                    {info.canCancel && verdict('CANCEL')}
                    {info.canQuery && (
                      <button type="button" disabled={busy} onClick={() => status(true)}>
                        {t('查询换汇原单')}
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
          {card && (
            <>
              <ConversionReview card={card} />
              <label className="check">
                <input
                  type="checkbox"
                  name="conversionChecked"
                  checked={checked}
                  disabled={busy}
                  onChange={(e) => accept(e.target.checked)}
                />
                {t('我已核对金额、费用、警告、市场波动和本次操作')}
              </label>
              <div className="actions">
                <button type="button" disabled={busy || !checked} onClick={confirm}>
                  【Human in the loop】 · {t(conversionActions[card.action])}
                </button>
                <button type="button" disabled={busy} onClick={forget}>
                  {t('放弃本次核对')}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </details>
  );
}
