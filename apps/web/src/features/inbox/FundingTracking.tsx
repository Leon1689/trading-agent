import { isIbkrPaperAccountId } from '../../../../../packages/contracts/src/account-id.ts';
import { useState, useEffect, useRef, useCallback } from 'react';
import type { ReactNode } from 'react';
import {
  matchesProtectionOffer,
  TrackingStatusSchema,
  TrackingChallengeSchema,
  TrackingReleaseResultSchema,
} from '../../../../../packages/contracts/src/funding-tracking.ts';
import type {
  TrackingStatus,
  TrackingChallenge,
} from '../../../../../packages/contracts/src/funding-tracking.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { brokerReadChanged, onBrokerReadChange } from '../../shared/broker-read-events.ts';
import { budgetMinor } from './execution-budget-input.ts';
import { FundingHistory, FundingReview } from './FundingReview.tsx';

interface Props {
  accountId: string;
  selectionRevision: number;
  client: ApiClient;
  onSaved(): void;
}
function sameSelection(
  value: { accountId: string; selectionRevision: number },
  accountId: string,
  revision: number,
): void {
  if (value.accountId !== accountId || value.selectionRevision !== revision)
    throw new UiInputError('跟踪依据已变化，请重新核对资金计划。');
}
export function FundingTracking({
  client,
  accountId,
  selectionRevision,
  onSaved,
}: Props): ReactNode {
  const t = useI18n();
  const [enabled, enable] = useState(false);
  const [additional, update] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState<unknown>(null);
  const [info, show] = useState<TrackingStatus | null>(null);
  const [card, setCard] = useState<TrackingChallenge | null>(null);
  const [saved, remember] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [ack, check] = useState(false);
  const [expired, mark] = useState(false);
  const current = useRef<AbortController | null>(null);
  const pending = useRef<TrackingChallenge | null>(null);
  const bound = {
    accountId,
    selectionRevision,
    allowedScopes: ['trade', 'compute', 'portfolio', 'broker', ...additional],
  };
  const discard = useCallback(() => {
    const old = pending.current;
    pending.current = null;
    if (old) {
      const { accountId, selectionRevision, challengeId } = old;
      void client
        .write(
          '/api/human/funding/release',
          { accountId, selectionRevision, challengeId },
          TrackingReleaseResultSchema,
        )
        .catch(() => {});
    }
  }, [client]);
  const clear = useCallback(() => {
    current.current?.abort();
    current.current = null;
    discard();
    show(null);
    fail(null);
    remember(null);
    mark(false);
    setBusy(false);
    setCard(null);
    check(false);
    setAmount('');
  }, [discard]);
  useEffect(() => {
    const stop = (): void => {
      clear();
      enable(false);
      update([]);
    };
    const remove = onBrokerReadChange(stop);
    const unsubscribe = onBrokerReadChange(clear, 'protection-read');
    window.addEventListener('pagehide', stop);
    return () => {
      remove();
      unsubscribe();
      window.removeEventListener('pagehide', stop);
      current.current?.abort();
      discard();
    };
  }, [clear, discard]);
  useEffect(() => {
    const source = info?.observation ?? info?.protectionOffer;
    const end = card?.expiresAt ?? source?.expiresAt;
    if (!end) return;
    const timeout = window.setTimeout(
      () => {
        if (card) {
          discard();
          setCard(null);
          check(false);
          fail(new UiInputError('跟踪确认卡已失效，请重新核对。'));
        }
        if (source && Date.parse(source.expiresAt) <= Date.now()) mark(true);
      },
      Math.max(0, Date.parse(end) - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [card, discard, info]);
  async function run(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (current.current || !enabled) return;
    const op = new AbortController();
    current.current = op;
    setBusy(true);
    fail(null);
    remember(null);
    try {
      await work(op.signal);
    } catch (e) {
      if (!op.signal.aborted) fail(e);
    } finally {
      if (current.current === op) {
        current.current = null;
        setBusy(false);
      }
    }
  }
  function load(refresh: boolean, useProtection?: TrackingStatus['protectionOffer']): void {
    void run(async (signal) => {
      if (refresh) brokerReadChanged('funding-read');
      show(null);
      mark(false);
      setAmount('');
      const result = await client.write(
        '/api/human/funding/status',
        { ...bound, refresh, ...(useProtection ? { useProtection } : {}) },
        TrackingStatusSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      sameSelection(result, accountId, selectionRevision);
      if (useProtection && !matchesProtectionOffer(result, useProtection))
        throw new UiInputError('跟踪依据已变化，请重新核对资金计划。');
      show(result);
    });
  }
  const canReview =
    info?.plan?.asOf &&
    info.observation &&
    !expired &&
    info.issues.every((issue) =>
      ['PLAN_PAUSED', 'TRACKING_LIMIT', 'ALLOCATION_FUNDING'].includes(issue),
    );
  function review(pause: boolean): void {
    void run(async (signal) => {
      if (!info?.plan || (!pause && !canReview)) return;
      const capitalMinor = pause ? null : budgetMinor(amount);
      if (capitalMinor !== null && (capitalMinor === '0' || capitalMinor.length > 16))
        throw new UiInputError('请核对正数金额，最多两位小数。');
      const body = {
        ...bound,
        planId: info.plan.id,
        planRevision: info.plan.revision,
        trackingRevision: info.trackingRevision,
        ...(pause
          ? { action: 'PAUSE' }
          : { action: 'SET', capitalMinor, snapshotId: info.observation?.snapshotId }),
      };
      const next = await client.write(
        '/api/human/funding/review',
        body,
        TrackingChallengeSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      sameSelection(next, accountId, selectionRevision);
      const d = next.decision;
      if (
        d.planId !== body.planId ||
        d.planRevision !== body.planRevision ||
        d.trackingRevision !== body.trackingRevision ||
        (pause
          ? d.action !== 'PAUSE'
          : d.capitalMinor !== capitalMinor ||
            d.observation?.snapshotId !== info.observation?.snapshotId)
      )
        throw new UiInputError('跟踪依据已变化，请重新核对资金计划。');
      pending.current = next;
      check(false);
      setCard(next);
    });
  }
  function decide(): void {
    void run(async (signal) => {
      if (!ack || !card || pending.current !== card) return;
      if (Date.parse(card.expiresAt) <= Date.now())
        throw new UiInputError('跟踪确认卡已失效，请重新核对。');
      const { challengeId, decision } = card;
      pending.current = null;
      setCard(null);
      check(false);
      show(null);
      setAmount('');
      const result = await client.write(
        '/api/human/funding/confirm',
        { ...bound, challengeId, humanConfirmed: true, acknowledgeNoTransfer: true },
        TrackingStatusSchema,
        'POST',
        signal,
      );
      signal.throwIfAborted();
      sameSelection(result, accountId, selectionRevision);
      if (
        result.trackingRevision !== decision.trackingRevision + 1 ||
        result.lastDecision?.action !== decision.action ||
        result.lastDecision.capitalMinor !== decision.capitalMinor ||
        result.plan?.id !== decision.planId
      )
        throw new UiInputError('跟踪依据已变化，请重新核对资金计划。');
      show(result);
      mark(false);
      remember(result.trackingRevision);
      onSaved();
    });
  }
  if (!isIbkrPaperAccountId(accountId) || selectionRevision < 1)
    return <p>{t('请先选择一个 DU 模拟账户。')}</p>;
  return (
    <section
      className="panel"
      data-tracking=""
      aria-label={t('PAPER 策略资金跟踪')}
      aria-busy={busy}
    >
      <h3>{accountId} · PAPER · USD</h3>
      <p>{t('只调整个人计划中的美元金额，不划款、不换汇、不自动下单。')}</p>
      <label className="check">
        <input
          name="trackingAccess"
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            clear();
            enable(e.target.checked);
            update([]);
          }}
        />
        {t('允许本次读取策略计划、账户和订单，计算可用资金')}
      </label>
      <ErrorNotice error={error} />
      {enabled && !card && (
        <>
          <details>
            <summary>{t('策略依赖的额外读取范围')}</summary>
            {['market', 'predict', 'ledger', 'files', 'researchWrite'].map((s) => (
              <label className="check" key={s}>
                <input
                  type="checkbox"
                  checked={additional.includes(s)}
                  disabled={busy}
                  onChange={(e) => {
                    clear();
                    update(
                      e.target.checked ? [...additional, s] : additional.filter((x) => x !== s),
                    );
                  }}
                />
                {s}
              </label>
            ))}
          </details>
          <div className="actions">
            <button disabled={busy} onClick={() => load(false)}>
              {t('读取本地跟踪记录')}
            </button>
            <button disabled={busy || info?.phase === 'NO_PLAN'} onClick={() => load(true)}>
              {t('刷新并保存账户快照')}
            </button>
          </div>
          {saved !== null && (
            <p role="status">{t('跟踪版本 {v} 已保存。未划款，未提交订单。', { v: saved })}</p>
          )}
          {info && (
            <FundingHistory
              value={info}
              expired={expired}
              busy={busy}
              onAdopt={(offer) => load(false, offer)}
            />
          )}
          {info?.plan && (
            <>
              <label>
                {t('本次跟踪金额 / USD')}
                <input
                  name="trackingAmount"
                  inputMode="decimal"
                  disabled={busy}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <div className="actions">
                <button
                  disabled={busy || !canReview || !amount.trim()}
                  onClick={() => review(false)}
                >
                  {t('核对跟踪金额')}
                </button>
                {info.lastDecision && info.phase !== 'PAUSED' && (
                  <button disabled={busy} onClick={() => review(true)}>
                    {t('核对暂停跟踪')}
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
      {enabled && card && (
        <section aria-label={t('确认资金跟踪')}>
          <FundingReview value={card.decision} />
          <p>{t('确认有效至 {time}', { time: card.expiresAt })}</p>
          <label className="check">
            <input
              name="trackingAcknowledged"
              type="checkbox"
              disabled={busy}
              checked={ack}
              onChange={(e) => check(e.target.checked)}
            />
            {t('我已核对账户与计划，了解本次仅变更本地跟踪，不划转资金')}
          </label>
          <div className="actions">
            <button type="button" disabled={busy || !ack} onClick={decide}>
              【Human in the loop】
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                discard();
                setCard(null);
                check(false);
              }}
            >
              {t('放弃本次核对')}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
