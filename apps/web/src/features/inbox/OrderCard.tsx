import { OrderFileReview } from './OrderFileReview.tsx';
import { ActivityCheck } from './ActivityCheck.tsx';
import { OrderReceiptSchema } from '../../../../../packages/contracts/src/orders.ts';
import { ChallengeSession } from './challenge-session.ts';
import { OrderObservationErrorNotice } from './OrderObservationErrorNotice.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { PaperAmendment } from './PaperAmendment.tsx';
import { OrderReplacement } from './OrderReplacement.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { LocalOrderResources } from './LocalOrderResources.tsx';
import { WheelEvidenceTimingFields } from '../../shared/WheelEvidenceTimingFields.tsx';
import { ExecutionBudgetSummary } from './ExecutionBudgets.tsx';
import { orderPresentation, quoteUpdateTime } from './order-presentation.ts';
import { ibkrFeed } from '../../../../../packages/contracts/src/ibkr-option-research.ts';
import { ibkrFeedLabels } from '../../shared/ibkr-feed-labels.ts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  HumanChallengeSchema,
  matchesReviewedOrder,
  reviewDeadline,
  JsonObjectSchema,
} from '../../../../../packages/contracts/src/api.ts';
import type { HumanChallenge } from '../../../../../packages/contracts/src/api.ts';
import type { ApiClient } from '../../shared/api.ts';
import { OrderSchema, localizedDisplay, document, documents } from '../../shared/models.ts';
import type { Order } from '../../shared/models.ts';
import { Metric, Status } from '../../shared/ui.tsx';
import {
  buildWheelEvidence,
  buildOrderResourceLinks,
  needsWheelEvidence,
} from './wheel-evidence.ts';
import { OrderDraftEditor } from './OrderDraftEditor.tsx';
import { OrderFieldDiff } from './OrderFieldDiff.tsx';
import { OrderResourceSummary } from './OrderResourceSummary.tsx';
import { WheelCashReserves } from '../../shared/WheelCashReserves.tsx';

function InactiveNotice({ order }: { order: Order }): ReactNode {
  const t = useI18n();
  const receipt = OrderReceiptSchema.safeParse(order.receipt).data;
  const detail =
    receipt?.status === 'Inactive' &&
    receipt.snapshot === true &&
    typeof order.brokerOrderId === 'string' &&
    order.brokerOrderId === receipt.orderId
      ? receipt.inactiveDetail
      : undefined;
  const draft = order.fields.timeInForce;
  const differs =
    detail?.kind === 'MATCHED' &&
    new Set([draft, detail.listTif, detail.detailTif].filter(Boolean)).size > 1;
  return (
    <div data-order-inactive className="notice" role="status">
      <strong>{t('原单未激活，后续状态仍可能变化。请只读查单，避免重复提交。')}</strong>
      {detail?.kind === 'MATCHED' ? (
        <>
          {detail.notSubmitted && <p>{t('IBKR 单笔详情显示 Order Not Submitted。')}</p>}
          {detail.cannotCancel && <p>{t('IBKR 显示当前不可撤单。')}</p>}
          {differs && (
            <p>
              {t('有效期不一致。原单 {draft}，列表 {list}，单笔详情 {detail}。', {
                draft: draft ?? t('未知'),
                list: detail.listTif ?? t('未知'),
                detail: detail.detailTif ?? t('未知'),
              })}
            </p>
          )}
        </>
      ) : (
        <p>
          {detail?.kind === 'MISMATCH'
            ? t('单笔详情与原单未能匹配。请在 IBKR 核对。')
            : t('尚未核实单笔详情。')}
        </p>
      )}
    </div>
  );
}
const actions = {
  SUBMIT: '提交模拟订单',
  REPLY: '确认券商警告',
  DECLINE: '拒绝券商警告',
  CANCEL: '请求撤单',
} as const satisfies Readonly<Record<string, MessageKey>>;
type Action = keyof typeof actions;

export function ApprovalScope({ challenge }: { challenge: HumanChallenge }): ReactNode {
  const t = useI18n();
  const { action, order, triggerScope } = challenge;
  const { fields } = order;
  const buy = fields.side === 'BUY';
  return (
    <div className="trigger-scope">
      <strong>{t('本次授权范围')} · IBKR PAPER</strong>
      <p>
        {fields.accountId} · {fields.symbol ?? t('未知')} · {fields.conid ?? t('未知')}
        {action === 'CANCEL' && (
          <>
            {' '}
            · {t('券商订单编号')} {order.brokerOrderId}
          </>
        )}
      </p>
      {(action === 'REPLY' || action === 'DECLINE') && <p>{t('仅答复当前这条券商警告。')}</p>}
      {triggerScope.canRestUntilExpiry ? (
        <>
          <p>
            {t(buy ? '买入' : '卖出')} {fields.quantity} · {fields.positionEffect} · {t('限价单')}{' '}
            {buy ? '≤' : '≥'} {fields.limitPrice} USD · {fields.timeInForce} · {fields.session}
          </p>
          <p>{t('仅限当前单腿限价单和本次操作。未授权后续条件触发、OCO、多腿或自动追加订单。')}</p>
          <p>{t('券商接受后，本单在有效期内可能继续挂单、部分或全部成交，无需再次确认。')}</p>
          <p>{t('倒计时仅限本次确认。每条新警告都要另行核对。')}</p>
        </>
      ) : (
        <p>{t('本次操作不新增订单。已有订单在券商确认终止前仍可能成交。')}</p>
      )}
    </div>
  );
}

function WheelReviewFields({ order, client }: { order: Order; client: ApiClient }): ReactNode {
  const t = useI18n();
  const cc = order.fields.right === 'CALL';
  return (
    <fieldset className="wheel-review">
      <legend>{t('人工已核对的 Wheel 证据')}</legend>
      <p className="fine-print">
        {t('未知事项保持未确认；任何勾选都不能覆盖服务端硬约束。金额为 USD，不能计入拟收权利金。')}
      </p>
      {cc ? (
        <>
          <div className="form-grid">
            <label>
              {t('N · 名义成本')}
              <input name="nominalCost" required />
            </label>
            <label>
              {t('P · 已确认净权利金')}
              <input name="netPremium" required />
            </label>
            <label>
              {t('Q · 已确认股数')}
              <input name="shares" required />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" name="positionConfirmed" />
            {t('股份与个人成本口径已核对')}
          </label>
        </>
      ) : (
        <>
          <div className="form-grid">
            <label>
              {t('现金金额')}
              <input name="cash" required />
            </label>
            <label>
              {t('现金口径')}
              <select name="basis">
                <option value="UNKNOWN">{t('尚未确认')}</option>
                <option value="GROSS_SETTLED">{t('总已结算现金（未扣现有义务）')}</option>
                <option value="AVAILABLE">{t('可用现金（已扣预留）')}</option>
              </select>
            </label>
            <label>
              {t('本次现金缓冲')}
              <input name="cashBuffer" required />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" name="cashConfirmed" />
            {t('现金、币种与口径已核对')}
          </label>
          <WheelCashReserves />
        </>
      )}
      <WheelEvidenceTimingFields required />
      <label>
        {t('全部已有短期权义务（每行：唯一ID CC或CSP 标的 张数 乘数 行权价）')}
        <textarea name="obligations" placeholder={t('无义务时留空，并单独确认完整性')} />
      </label>
      <label className="check">
        <input type="checkbox" name="obligationsComplete" />
        {t('所有已有义务均已列出；留空表示已确认没有义务')}
      </label>
      <label>
        {t('卖股及其他股份预留（每行：唯一ID 标的 股数）')}
        <textarea name="reservations" />
      </label>
      <label className="check">
        <input type="checkbox" name="reservationsComplete" />
        {t('股份预留清单完整；留空表示已确认没有预留')}
      </label>
      <LocalOrderResources order={order} client={client} />
      <div className="scope-grid">
        {[
          ['deliverable', t('合约乘数与标准交割物已核验')],
          ['fresh', t('数据在允许的有效期内')],
          ['reconciled', t('账户与策略数据已对账')],
          ['complete', t('输入与账户义务完整')],
          ['assignment', t('愿意接受对应指派')],
          ['batch', t('批次分配口径已确认')],
          ['liquidity', t('流动性检查通过')],
          ['events', t('事件风险检查通过')],
          ['concentration', t('集中度检查通过')],
        ].map(([name, label]) => (
          <label className="check" key={name}>
            <input type="checkbox" name={name} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function OrderCard({
  order,
  activeAccount,
  selectionRevision = 0,
  client,
  onChange,
  reviews,
}: {
  order: Order;
  activeAccount?: string;
  client: ApiClient;
  onChange: () => Promise<void>;
  reviews?: ChallengeSession;
  selectionRevision?: number;
}): ReactNode {
  const t = useI18n();
  const [fallback] = useState(() => new ChallengeSession(client));
  const session = reviews ?? fallback;
  const binding = JSON.stringify([order.id, order.revision, selectionRevision]);
  const [lastMiss, setLastMiss] = useState<string | null>(null);
  const unmatched =
    !!order.lookupGap ||
    order.state?.kind === 'UNMATCHED' ||
    lastMiss === binding ||
    order.reconciliation === 'NOT_FOUND_NOT_PROOF_OF_FAILURE';
  const currentBinding = useRef<string | null>(binding);
  currentBinding.current = binding;
  useEffect(() => {
    currentBinding.current = binding;
    return () => {
      currentBinding.current = null;
    };
  }, [binding]);
  const [reviewCard, setChallenge] = useState<{
    card: HumanChallenge;
    order: Order;
    binding: string;
  } | null>(null);
  const challenge = reviewCard?.binding === binding ? reviewCard.card : null;
  useEffect(
    () => () => {
      if (challenge) void session.release(challenge).catch(() => {});
    },
    [challenge, session],
  );
  const [amending, setAmending] = useState(false);
  const [editingDirty, setEditingDirty] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    setChallenge(null);
    setAccepted(false);
    setBusy(false);
    setError(null);
    setEditingDirty(false);
    setClock(Date.now());
  }, [binding]);
  const viewed = reviewCard?.binding === binding ? reviewCard.order : order;
  const fields = viewed.fields;
  const presentation = orderPresentation(viewed);
  const detail = order.lookupGap?.detail;
  const observedAt = viewed.receipt?.observedAt;
  const actionsAvailable = orderPresentation(order);
  const deadline =
    order.expiresAt && (actionsAvailable.canReviewSubmit || actionsAvailable.canReviewReply)
      ? reviewDeadline(order.expiresAt, order.fields)
      : Infinity;
  const previewExpired = deadline <= clock;
  useEffect(() => {
    const target = challenge ? Date.parse(challenge.expiresAt) : deadline;
    if (!Number.isFinite(target) || target <= clock) return;
    const timer = window.setTimeout(
      () => setClock(Date.now()),
      Math.min(Math.max(0, target - Date.now()), challenge ? 1000 : 2_147_483_647),
    );
    return () => window.clearTimeout(timer);
  }, [challenge, deadline, clock]);
  const whatIf = document(document(viewed.preview).whatIf);
  const amount = document(whatIf.amount);
  const quote = documents(document(viewed.preview).quote)[0];
  const notice = typeof whatIf.warn === 'string' ? whatIf.warn.trim() : '';
  const quoteTime = quoteUpdateTime(quote?.updated, document(viewed.preview).receivedAt);
  const label =
    typeof quote?.marketDataAvailability === 'string' ? quote.marketDataAvailability : null;
  const feed = ibkrFeed(label && /^[RDZYNi][Pp]?B?$/.test(label) ? label : null);
  const quoteIncomplete =
    feed === 'UNKNOWN' ||
    [quote?.last, quote?.bid, quote?.ask, quoteTime].some(
      (v) => v == null || (typeof v === 'string' && !v.trim()),
    );
  const expired = !!challenge && Date.parse(challenge.expiresAt) <= clock;
  async function perform(work: () => Promise<unknown>, reload = true): Promise<void> {
    const startedFor = currentBinding.current;
    setBusy(true);
    setError(null);
    try {
      await work();
      if (reload && currentBinding.current === startedFor) await onChange();
    } catch (failure) {
      if (currentBinding.current === startedFor) setError(failure);
    } finally {
      if (currentBinding.current === startedFor) setBusy(false);
    }
  }
  async function review(action: Action, form?: FormData): Promise<void> {
    const startedFor = currentBinding.current;
    setChallenge(null);
    setAccepted(false);
    await session.issuingReview(() =>
      perform(async () => {
        const wheelEvidence =
          action === 'SUBMIT' && needsWheelEvidence(order) && form
            ? buildWheelEvidence(order, form)
            : undefined;
        const next = await client.write(
          `/api/human/order-drafts/${encodeURIComponent(order.id)}/challenge`,
          {
            revision: order.revision,
            action,
            ...(wheelEvidence && form
              ? { wheelEvidence, resourceLinks: buildOrderResourceLinks(form) }
              : {}),
          },
          HumanChallengeSchema,
        );
        session.hold(next);
        const frozen = OrderSchema.safeParse(next.order);
        if (
          currentBinding.current !== startedFor ||
          next.action !== action ||
          !frozen.success ||
          !matchesReviewedOrder(order, frozen.data)
        ) {
          await session.release(next);
          if (currentBinding.current === startedFor)
            throw new UiInputError('确认卡与当前拟单版本不一致，请刷新后重新核对。');
          return;
        }
        setClock(Date.now());
        setChallenge({ card: next, order: frozen.data, binding });
      }, false),
    );
  }
  async function confirm(): Promise<void> {
    if (!challenge || !accepted || expired || busy) return;
    const now = Date.now();
    if (now >= Date.parse(challenge.expiresAt)) {
      setClock(now);
      return;
    }
    if (!session.take(challenge)) return;
    const current = challenge;
    setChallenge(null);
    setAccepted(false);
    await perform(async () => {
      await client.write(
        `/api/human/order-drafts/${encodeURIComponent(order.id)}/confirm`,
        {
          revision: current.revision,
          challengeId: current.challengeId,
          accepted: true,
        },
        OrderSchema,
      );
    });
  }
  async function watch(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const interval = String(new FormData(event.currentTarget).get('interval') ?? '').trim();
    await perform(async () => {
      const intervalMs = Number(interval) * 60_000;
      if (!interval || !Number.isSafeInteger(intervalMs) || intervalMs <= 0)
        throw new UiInputError('请明确只读跟踪间隔。');
      const state = await client.get('/api/monitoring', JsonObjectSchema);
      const prior = documents(state.watches).find((row) => row.id === order.id);
      await client.write(
        `/api/monitoring/orders/${encodeURIComponent(order.id)}`,
        {
          revision: typeof prior?.revision === 'number' ? prior.revision : 0,
          enabled: true,
          intervalMs,
        },
        JsonObjectSchema,
        'PUT',
      );
    });
  }
  return (
    <article className="order-card">
      {order.synthetic === true && <p className="notice">{t('合成数据环境，未连接券商核验')}</p>}
      <header>
        <div>
          <span className="eyebrow">{t('IBKR PAPER · 独立人工确认')}</span>
          <h3>
            {fields.symbol ?? t('待补充标的')} · {fields.side ?? t('待补充方向')}
          </h3>
        </div>
        <Status
          value={
            unmatched &&
            ['ACKNOWLEDGED', 'PARTIALLY_FILLED', 'INACTIVE'].includes(presentation.kind)
              ? 'UNMATCHED'
              : presentation.kind
          }
        />
      </header>
      <dl className="metrics">
        <Metric label={t('账户')} value={fields.accountId} />
        <Metric
          label={t('资产 / 开平仓')}
          value={`${fields.assetClass ?? t('未知')} / ${fields.positionEffect ?? t('未知')}`}
        />
        <Metric label={t('数量')} value={fields.quantity} />
        <Metric label={t('每股/每份限价')} value={fields.limitPrice} />
        <Metric label={t('币种')} value={fields.currency} />
        <Metric label={t('合约ID')} value={fields.conid?.toString()} />
        {typeof viewed.brokerOrderId === 'string' && (
          <Metric label={t('券商订单编号')} value={viewed.brokerOrderId} />
        )}
        <Metric
          label={t('有效期 / 时段')}
          value={`${fields.timeInForce ?? t('未知')} / ${fields.session ?? t('未知')}`}
        />
        <Metric label={t('预计佣金')} value={amount.commission} />
        {fields.assetClass === 'OPTION' && (
          <>
            <Metric
              label={t('到期 / 方向')}
              value={`${fields.expiration ?? t('未知')} / ${fields.right ?? t('未知')}`}
            />
            <Metric label={t('行权价')} value={fields.strike} />
            <Metric label={t('合约乘数')} value={fields.multiplier} />
          </>
        )}
      </dl>
      <p className="fine-print">
        {t('本地草案编号')} <code>{viewed.id}</code>
        <br />
        {t('版本 {revision} · 预览有效期 {expires}', {
          revision: viewed.revision,
          expires: viewed.expiresAt ?? t('尚无预览'),
        })}
        <br />
        {t('报价时点 {at} · 买价 {bid} / 卖价 {ask}', {
          at: localizedDisplay(quoteTime, t),
          bid: localizedDisplay(quote?.bid, t),
          ask: localizedDisplay(quote?.ask, t),
        })}
        {viewed.preview != null && (
          <>
            <br />
            {t('最新成交价 {last} · 行情标识 {flag}', {
              last: localizedDisplay(quote?.last, t),
              flag: [
                localizedDisplay(quote?.marketDataAvailability, t),
                t(ibkrFeedLabels[feed]),
              ].join(' · '),
            })}
            <br />
            {t('预览接收时间 {time}', {
              time: localizedDisplay(document(viewed.preview).receivedAt, t),
            })}
          </>
        )}
      </p>
      {viewed.preview != null && quoteIncomplete && (
        <p className="notice">{t('报价信息不完整。限价是订单条件，不能据此判断当前市价。')}</p>
      )}
      {notice && (
        <section className="notice" role="status" aria-label={t('IBKR 预览提示')}>
          <strong>{t('IBKR 预览提示')}</strong>
          <p className="ibkr-preview-notice" dir="auto">
            {notice}
          </p>
        </section>
      )}
      {viewed.lastEdit && (
        <section aria-label={t('最近保存的草案差异')}>
          <h4>{t('最近保存的字段修改')}</h4>
          <p>
            {t('从版本 {before} 修改 · {at}；当前记录版本 {revision}。旧预览与审批已失效。', {
              before: viewed.lastEdit.fromRevision,
              at: viewed.lastEdit.at,
              revision: viewed.revision,
            })}
          </p>
          <OrderFieldDiff before={viewed.lastEdit.before} after={viewed.lastEdit.after} />
        </section>
      )}
      {viewed.budgetAssessment != null && (
        <ExecutionBudgetSummary value={viewed.budgetAssessment} />
      )}
      {viewed.accountResourceReview != null && (
        <OrderResourceSummary
          value={viewed.accountResourceReview}
          coverage={challenge ? viewed.wheelCoverage : undefined}
        />
      )}
      {viewed.warnings?.map((warning, index) => (
        <p key={index} className="notice">
          {warning}
        </p>
      ))}
      {presentation.kind === 'CANCEL_PENDING' && (
        <p role="status" className="notice">
          {t('撤单请求已受理，仍需确认最终结果。请点击「只读查询最新状态」，核对成交和剩余数量。')}
        </p>
      )}
      {viewed.state?.kind === 'UNKNOWN' && viewed.state.action === 'CANCEL' ? (
        <div role="status" className="notice">
          {t('撤单结果未核实，原单可能仍有效。请先查单，切勿重复发送。')}
          {viewed.lastError && (
            <details>
              <summary>{t('服务端原始说明')}</summary>
              {viewed.lastError}
            </details>
          )}
        </div>
      ) : (
        viewed.lastError && <p className="notice">{viewed.lastError}</p>
      )}
      {!challenge &&
        !unmatched &&
        presentation.kind === 'ACKNOWLEDGED' &&
        viewed.receipt?.snapshot !== true && (
          <p role="status" className="fine-print">
            {t('已收到订单编号。请先只读查单，核对成交和剩余数量，再决定是否改价或撤单。')}
          </p>
        )}
      {unmatched && (
        <div role="status" className="notice" data-order-unmatched>
          <p>{t('本次未查到订单。无法据此判定失败，请在券商核对，避免重复提交。')}</p>
          {order.lookupGap && (
            <p>{t('首次未查到原单的时间为 {time}。', { time: order.lookupGap.since })}</p>
          )}
          {detail?.kind === 'UNAVAILABLE' && <p>{t('单笔详情暂不可用。请稍后只读查单。')}</p>}
          {detail?.kind === 'UNVERIFIED' && <p>{t('单笔详情未通过核对。请在 IBKR 确认原单。')}</p>}
          {detail?.kind === 'DETAIL_ONLY' && (
            <p>
              {t('仅单笔详情返回 {status}。列表未匹配，操作仍暂停。', { status: detail.status })}
            </p>
          )}
          <strong>{t('上次已知记录')}</strong>
          {typeof observedAt === 'string' &&
            /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(observedAt) && (
              <p>{t('上次回执时间为 {time}。', { time: observedAt })}</p>
            )}
        </div>
      )}
      {(unmatched || presentation.kind === 'INACTIVE') &&
        !!activeAccount &&
        selectionRevision > 0 &&
        activeAccount === order.fields.accountId &&
        order.fields.assetClass === 'STOCK' &&
        order.mode === 'IBKR_PAPER' &&
        order.synthetic === false &&
        !!order.brokerOrderId && (
          <>
            <OrderFileReview
              key={'file' + binding}
              order={order}
              accountId={activeAccount}
              disabled={busy}
            />
            {unmatched && order.lookupGap && (
              <ActivityCheck
                key={binding}
                id={order.id}
                revision={order.revision}
                client={client}
                selectionRevision={selectionRevision}
                accountId={activeAccount}
                disabled={busy}
              />
            )}
          </>
        )}
      {viewed.receipt && (
        <p className="receipt">
          {t('券商状态：{status} · 成交 {filled} / 剩余 {remaining}。接收订单不等于成交。', {
            status: localizedDisplay(viewed.receipt.status, t),
            filled: localizedDisplay(viewed.receipt.filledQuantity, t),
            remaining: localizedDisplay(viewed.receipt.remainingQuantity, t),
          })}
        </p>
      )}
      {!unmatched && presentation.kind === 'INACTIVE' && <InactiveNotice order={viewed} />}
      {viewed.missing?.length ? (
        <ul>
          {viewed.missing.map((item) => (
            <li key={item.field}>{item.question}</li>
          ))}
        </ul>
      ) : null}
      {!unmatched && presentation.kind === 'UNKNOWN' && viewed.receipt?.snapshot === true && (
        <p role="status" className="fine-print">
          {t(
            '最新回执尚不能确认订单状态。请核对原始数量与完整快照；这不表示订单失败，也不会重新提交。',
          )}
        </p>
      )}
      <OrderObservationErrorNotice error={error} />
      {!challenge && !unmatched && presentation.kind !== 'INACTIVE' && (
        <PaperAmendment
          key={JSON.stringify([order.id, order.revision, selectionRevision])}
          order={order}
          selectionRevision={selectionRevision}
          onChange={onChange}
          blocked={busy}
          onReview={setAmending}
          client={client}
        />
      )}
      <OrderReplacement
        key={`replacement-${viewed.id}-${viewed.revision}`}
        order={viewed}
        client={client}
        onChange={onChange}
        readOnly={
          unmatched ||
          presentation.kind === 'INACTIVE' ||
          !!challenge ||
          amending ||
          (!!viewed.amendment &&
            ['SUBMITTING', 'AWAITING_REPLY', 'ACKNOWLEDGED', 'UNKNOWN'].includes(
              viewed.amendment.stage,
            ))
        }
      />
      {!challenge && (
        <>
          {actionsAvailable.editable && (
            <>
              <div className="actions">
                <button
                  type="button"
                  disabled={busy || editingDirty}
                  onClick={() => {
                    void perform(() =>
                      client.write(
                        `/api/order-drafts/${encodeURIComponent(order.id)}/preview`,
                        { revision: order.revision },
                        OrderSchema,
                      ),
                    );
                  }}
                >
                  {t('刷新券商预览')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void perform(() =>
                      client.write(
                        `/api/order-drafts/${encodeURIComponent(order.id)}/discard`,
                        { revision: order.revision },
                        OrderSchema,
                      ),
                    );
                  }}
                >
                  {t('放弃未提交草案')}
                </button>
              </div>
              <details>
                <summary>{t('修改草案（原预览与确认失效）')}</summary>
                <OrderDraftEditor
                  key={`${order.id}-${order.revision}`}
                  order={order}
                  client={client}
                  onSaved={onChange}
                  onDirtyChange={setEditingDirty}
                  disabled={busy}
                />
              </details>
            </>
          )}
          {editingDirty && (
            <p className="notice">
              {t(
                '有未保存修改；请先保存或取消，再核对券商预览与确认卡。现有预览只对应当前已保存字段。',
              )}
            </p>
          )}
          {actionsAvailable.canReviewSubmit && !editingDirty && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void review('SUBMIT', new FormData(event.currentTarget));
              }}
            >
              {needsWheelEvidence(order) && <WheelReviewFields order={order} client={client} />}
              {previewExpired && <p className="notice">{t('已过期，请重新预览')}</p>}
              <button type="submit" disabled={busy || previewExpired}>
                {t('核对并生成冻结确认卡')}
              </button>
            </form>
          )}
          {actionsAvailable.canReviewReply && (
            <div className="actions">
              {previewExpired && (
                <p className="notice">
                  {t('预览已过期，不能接受警告。你仍可单独核对并拒绝这条警告。')}
                </p>
              )}
              <button
                type="button"
                disabled={busy || previewExpired}
                onClick={() => {
                  void review('REPLY');
                }}
              >
                {t('核对本次券商警告')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void review('DECLINE');
                }}
              >
                {t('准备拒绝警告')}
              </button>
            </div>
          )}
          {!unmatched &&
            actionsAvailable.canReviewCancel &&
            !amending &&
            viewed.amendment?.stage !== 'SUBMITTING' &&
            viewed.amendment?.stage !== 'AWAITING_REPLY' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void review('CANCEL');
                }}
              >
                {t('准备撤单确认')}
              </button>
            )}
        </>
      )}
      {actionsAvailable.canRefresh && !amending && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setChallenge(null);
            setAccepted(false);
            void perform(async () => {
              if (challenge) await session.release(challenge);
              const read = await client.write(
                `/api/orders/${encodeURIComponent(order.id)}/refresh`,
                {},
                OrderSchema,
              );
              if (currentBinding.current !== binding) return;
              if (
                read.id !== order.id ||
                read.fields.accountId !== order.fields.accountId ||
                read.revision < order.revision
              )
                throw new UiInputError('查单结果与原订单不一致，请在券商核对。');
              setLastMiss(
                read.reconciliation === 'NOT_FOUND_NOT_PROOF_OF_FAILURE'
                  ? JSON.stringify([read.id, read.revision, selectionRevision])
                  : null,
              );
            });
          }}
        >
          {t('只读查询最新状态')}
        </button>
      )}
      {!challenge && actionsAvailable.canWatch && (
        <details>
          <summary>{t('启用后台只读跟踪')}</summary>
          <form
            onSubmit={(event) => {
              void watch(event);
            }}
          >
            <label>
              {t('查询间隔 / 分钟')}
              <input name="interval" type="number" min="0.01" step="any" required />
            </label>
            <p className="fine-print">
              {t('跟踪器只查询此订单状态，不重发未知订单、不自动确认券商警告。')}
            </p>
            <button type="submit" disabled={busy}>
              {t('启用本单只读跟踪')}
            </button>
          </form>
        </details>
      )}
      {challenge && (
        <section className="human-review" aria-label={t('人工确认')}>
          <h4>Human in the loop · {t(actions[challenge.action])}</h4>
          <ApprovalScope challenge={challenge} />
          <p>
            {t(
              '以上是服务器冻结的版本 {revision}。账户、数量、价格、费用、时段和风险均需你本人核对。',
              { revision: challenge.revision },
            )}
          </p>
          <p>
            {expired
              ? t(
                  challenge.action === 'SUBMIT'
                    ? '确认已过期，请刷新预览后重新核对。'
                    : '核对已过期，请关闭后重新核对。',
                )
              : t('本次确认剩余 {seconds} 秒', {
                  seconds: Math.max(0, Math.ceil((Date.parse(challenge.expiresAt) - clock) / 1000)),
                })}
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={accepted}
              disabled={expired || busy}
              onChange={(event) => setAccepted(event.target.checked)}
            />
            {t('我已逐项核对，确认这是指定 DU 账户的模拟环境动作。')}
          </label>
          <div className="actions">
            <button
              className="human-button"
              type="button"
              disabled={!accepted || expired || busy}
              onClick={() => {
                void confirm();
              }}
            >
              Human in the loop · {t(actions[challenge.action])}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setChallenge(null);
                setAccepted(false);
                void perform(() => session.release(challenge));
              }}
            >
              {t('退出本次确认')}
            </button>
          </div>
        </section>
      )}
    </article>
  );
}
