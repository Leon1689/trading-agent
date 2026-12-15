import { isIbkrPaperAccountId } from '../../../../../packages/contracts/src/account-id.ts';
import { useRef, useEffect, useState, useCallback } from 'react';
import type { ReactNode } from 'react';
import type { Order } from '../../shared/models.ts';
import type { ApiClient } from '../../shared/api.ts';
import { UiInputError } from '../../shared/input-error.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { amendmentActions, amendmentIssues } from '../../shared/amendment-notices.ts';
import { AmendmentPriceSchema } from '../../../../../packages/contracts/src/amendment-state.ts';
import type { AmendmentAction } from '../../../../../packages/contracts/src/amendment-state.ts';
import type {
  AmendmentChallenge,
  AmendmentStatus,
} from '../../../../../packages/contracts/src/paper-amendment.ts';
import {
  AmendmentChallengeSchema,
  AmendmentStatusSchema,
  AmendmentReleaseResultSchema,
} from '../../../../../packages/contracts/src/paper-amendment.ts';
import { AmendmentReview, AmendmentRecord } from './AmendmentReview.tsx';

interface Props {
  client: ApiClient;
  order: Order;
  selectionRevision: number;
  blocked: boolean;
  onReview(value: boolean): void;
  onChange(): Promise<void>;
}
const invalid = (): UiInputError => new UiInputError('改价数据已变化，刷新原单后重新核对。');
export function PaperAmendment({
  client,
  order,
  selectionRevision,
  blocked,
  onReview,
  onChange,
}: Props): ReactNode {
  const t = useI18n();
  const [price, update] = useState('');
  const [busy, lock] = useState(false);
  const [error, fail] = useState<unknown>(null);
  const [status, show] = useState<AmendmentStatus | null>(null);
  const [accepted, accept] = useState(false);
  const [card, display] = useState<AmendmentChallenge | null>(null);
  const current = useRef<AbortController | null>(null);
  const pending = useRef<AmendmentChallenge | null>(null);
  const discard = useCallback(() => {
    const old = pending.current;
    pending.current = null;
    if (!old) return;
    const { accountId, orderId, revision, selectionRevision, challengeId } = old;
    void client
      .write(
        '/api/human/amendments/release',
        { accountId, orderId, revision, selectionRevision, challengeId },
        AmendmentReleaseResultSchema,
      )
      .catch(() => {});
  }, [client]);
  const clear = useCallback(() => {
    current.current?.abort();
    current.current = null;
    discard();
    display(null);
    show(null);
    fail(null);
    accept(false);
    update('');
    lock(false);
    onReview(false);
  }, [onReview, discard]);
  useEffect(() => {
    window.addEventListener('pagehide', clear);
    return () => {
      window.removeEventListener('pagehide', clear);
      current.current?.abort();
      discard();
      onReview(false);
    };
  }, [clear, discard, onReview]);
  useEffect(() => {
    if (!card) return;
    const timer = window.setTimeout(
      () => {
        if (pending.current !== card) return;
        clear();
        fail(new UiInputError('改价核对已过期，请查单或单独核对拒绝警告。'));
      },
      Math.max(0, Date.parse(card.expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [card, clear]);
  const { fields: f } = order;
  const accountId = f.accountId;
  const original = f.limitPrice;
  const bound = { accountId, orderId: order.id, revision: order.revision, selectionRevision };
  const lookup = { ...bound, humanReviewed: true };
  const matches = (v: AmendmentStatus | AmendmentChallenge): boolean =>
    v.accountId === accountId &&
    v.orderId === order.id &&
    v.selectionRevision === selectionRevision;
  const valid =
    !!accountId &&
    isIbkrPaperAccountId(accountId) &&
    selectionRevision > 0 &&
    order.mode === 'IBKR_PAPER';
  if (!valid || !original || (!order.amendment && order.status !== 'ACKNOWLEDGED')) return null;
  async function run(task: (s: AbortSignal) => Promise<void>): Promise<void> {
    if (!valid || blocked || current.current) return;
    const c = new AbortController();
    current.current = c;
    lock(true);
    fail(null);
    onReview(true);
    try {
      await task(c.signal);
    } catch (e) {
      if (!c.signal.aborted) fail(e);
    } finally {
      if (current.current === c) {
        current.current = null;
        lock(false);
        onReview(!!pending.current);
      }
    }
  }
  function read(reconcile = false): void {
    void run(async (signal) => {
      const next = await client.write(
        reconcile ? '/api/human/amendments/reconcile' : '/api/human/amendments/status',
        lookup,
        AmendmentStatusSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      if (!matches(next) || next.revision !== order.revision + (reconcile ? 1 : 0)) throw invalid();
      if (reconcile) await onChange();
      else show(next);
    });
  }
  function review(action: AmendmentAction): void {
    void run(async (signal) => {
      const targetLimit = price.trim();
      if (
        action === 'MODIFY' &&
        (!AmendmentPriceSchema.safeParse(targetLimit).success ||
          (f.side === 'BUY'
            ? Number(targetLimit) >= Number(original)
            : Number(targetLimit) <= Number(original)))
      )
        throw new UiInputError('请检查限价，只支持买入调低或卖出调高，最多四位小数。');
      const next = await client.write(
        '/api/human/amendments/review',
        { ...lookup, action, ...(action === 'MODIFY' ? { targetLimit } : {}) },
        AmendmentChallengeSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      const terms = next.basis.terms;
      if (
        !matches(next) ||
        next.action !== action ||
        next.revision !== bound.revision ||
        terms.brokerOrderId !== order.brokerOrderId ||
        terms.clientOrderId !== order.clientOrderId ||
        Object.entries(terms.fields).some(([key, value]) => Reflect.get(f, key) !== value) ||
        terms.targetLimit !== (action === 'MODIFY' ? targetLimit : order.amendment?.targetLimit)
      )
        throw invalid();
      pending.current = next;
      accept(false);
      display(next);
    });
  }
  function confirm(): void {
    void run(async (signal) => {
      if (
        !accepted ||
        !card ||
        pending.current !== card ||
        Date.parse(card.expiresAt) <= Date.now()
      )
        throw invalid();
      const { challengeId } = card;
      pending.current = null;
      display(null);
      accept(false);
      show(null);
      const result = await client.write(
        '/api/human/amendments/confirm',
        { ...bound, challengeId, humanConfirmed: true, acknowledgeWorkingOrder: true },
        AmendmentStatusSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      if (
        !matches(result) ||
        result.revision !== order.revision + 2 ||
        result.amendment?.action !== card.action ||
        result.amendment.targetLimit !== card.basis.terms.targetLimit
      )
        throw invalid();
      await onChange();
    });
  }
  return (
    <section data-price-change="" aria-label={t('原单改价')} aria-busy={busy}>
      {order.amendment && <AmendmentRecord state={order.amendment} />}
      <details
        onToggle={(e) => {
          if (!e.currentTarget.open) clear();
        }}
      >
        <summary>{t('原单改价')}</summary>
        <p>{t('原订单数量不变。改数量或处理部分成交时，请使用撤单后替代流程。')}</p>
        <ErrorNotice error={error} />
        {!card && (
          <>
            <button type="button" disabled={blocked || busy} onClick={() => read()}>
              {t('检查改价条件')}
            </button>
            {status?.issue && <p role="status">{t(amendmentIssues[status.issue])}</p>}
            {status?.canAmend && (
              <>
                <p>{t('可核对本次改价。仅支持未成交的美元股票限价单，买入调低或卖出调高。')}</p>
                <label>
                  {t('拟改限价 / USD')}
                  <input
                    inputMode="decimal"
                    name="newLimit"
                    value={price}
                    disabled={busy || blocked}
                    onChange={(e) => update(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  disabled={!price.trim() || busy || blocked}
                  onClick={() => review('MODIFY')}
                >
                  {t('请求改价预览')}
                </button>
              </>
            )}
            <div className="actions">
              {status?.canReply && (
                <button type="button" disabled={blocked || busy} onClick={() => review('ACCEPT')}>
                  {t(amendmentActions.ACCEPT)}
                </button>
              )}
              {status?.canDecline && (
                <button type="button" disabled={blocked || busy} onClick={() => review('DECLINE')}>
                  {t(amendmentActions.DECLINE)}
                </button>
              )}
              {status?.canReconcile && (
                <button type="button" disabled={blocked || busy} onClick={() => read(true)}>
                  {t('查询并核实新限价')}
                </button>
              )}
            </div>
          </>
        )}
        {card && (
          <>
            <AmendmentReview card={card} />
            <label className="check">
              <input
                name="amendChecked"
                type="checkbox"
                checked={accepted}
                disabled={busy}
                onChange={(e) => accept(e.target.checked)}
              />
              {t('我已核对原单、拟改价格、警告和本次操作')}
            </label>
            <div className="actions">
              <button type="button" disabled={busy || !accepted || blocked} onClick={confirm}>
                【Human in the loop】 · {t(amendmentActions[card.action])}
              </button>
              <button type="button" disabled={busy} onClick={clear}>
                {t('放弃本次核对')}
              </button>
            </div>
          </>
        )}
      </details>
    </section>
  );
}
