import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  LedgerOptionOpenContextSchema,
  LedgerOptionOpenInputSchema,
  LedgerOptionOpenPreviewSchema,
  LedgerOptionOpenResultSchema,
} from '../../../../../packages/contracts/src/ledger-option-open.ts';
import type {
  LedgerOptionOpenContext,
  LedgerOptionOpenPreview,
} from '../../../../../packages/contracts/src/ledger-option-open.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { correctionCents } from './ledger-correction-input.ts';
import { ledgerCents } from './OpeningCoverageEditor.tsx';
interface Props {
  client: ApiClient;
  symbol: string;
  hidden: boolean;
  accountId: string | null;
  bindingRevision: number;
  ready: boolean;
  onSaved(): Promise<void>;
}
export function LedgerOptionOpen(props: Props): ReactNode {
  const t = useI18n();
  if (props.hidden) return <p>{t('金额隐藏期间不读取或预览实际开仓记录。')}</p>;
  if (!props.ready || !props.accountId)
    return <p>{t('记录实际开仓前，请先核对当前版本账本的USD账户归属。')}</p>;
  return (
    <Workspace
      key={`${props.symbol}:${props.accountId}:${props.bindingRevision}`}
      {...props}
      accountId={props.accountId}
    />
  );
}
function Workspace(props: Props & { accountId: string }): ReactNode {
  const t = useI18n();
  const [permission, setPermission] = useState<ApiClient | null>(null);
  return (
    <details className="ledger-option-open">
      <summary>{t('预览并记录 {symbol} 实际开仓', { symbol: props.symbol })}</summary>
      <p>
        {t(
          '仅记录已实际卖出开仓的CC或CSP及实际权利金和费用。须先明确期初现金流截止范围，计划交易不能计入。',
        )}
      </p>
      <p>
        {t(
          '滚仓可关联原交易，但新开仓与旧买回分别记账；不假定两腿同时成交。此处不发送订单，不证明覆盖、券商结算或可用资金。',
        )}
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={permission === props.client}
          onChange={(e) => setPermission(e.target.checked ? props.client : null)}
        />
        {t('允许本次读取个人账本和核对账户 {account} 的归属；这不是交易授权', {
          account: props.accountId,
        })}
      </label>
      {permission === props.client && <Records {...props} />}
    </details>
  );
}
function Records({
  client,
  symbol,
  accountId,
  bindingRevision,
  onSaved,
}: Props & { accountId: string }): ReactNode {
  const t = useI18n();
  const [data, setData] = useState<LedgerOptionOpenContext | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [offset, setOffset] = useState(0);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [client]);
  const access = {
    accountId,
    expectedBindingRevision: bindingRevision,
    allowedScopes: ['ledger', 'broker'],
  };
  async function load(nextOffset = 0): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setData(null);
    setError(null);
    try {
      const result = await client.write(
        '/api/human/ledger-option-open/context',
        { ...access, input: { symbol, offset: nextOffset, limit: 50 } },
        LedgerOptionOpenContextSchema,
        'POST',
        controller.signal,
      );
      if (result.symbol !== symbol) throw new UiInputError('返回标的与当前账本不符。');
      if (!controller.signal.aborted) {
        setData(result);
        setOffset(nextOffset);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section aria-label={t('{symbol}实际开仓工作区', { symbol })}>
      <ErrorNotice error={error} />
      <button
        disabled={busy}
        onClick={() => {
          void load();
        }}
      >
        {t('读取 {symbol} 开仓核对资料', { symbol })}
      </button>
      {busy && <p role="status">{t('正在核对账本和账户版本…')}</p>}
      {data && (
        <>
          <p>
            {t(
              '固定账本版本 {revision} · 账户 {account} · 本页 {count} / 全部 {total} 笔期权交易',
              {
                revision: data.revision,
                account: accountId,
                count: data.trades.length,
                total: data.total,
              },
            )}
          </p>
          {data.openingCoverage && (
            <p>
              {t('期初已涵盖至 {date}（含当日） · 来源 {source}', {
                date: data.openingCoverage.throughDate,
                source: data.openingCoverage.sourceRef,
              })}
            </p>
          )}
          <ul>
            {data.trades.map((row) => (
              <li key={row.id}>
                {t('{id} · {strategy} · {contracts}张 · {status} · {date}', {
                  id: row.id,
                  strategy: row.strategy,
                  contracts: row.contracts,
                  status: row.status,
                  date: row.date,
                })}
                {row.openEvidence && (
                  <>
                    <p>
                      {t(' · 来源账户 {account} · 事件 {event} · {source}', {
                        account: row.openEvidence.source.accountId,
                        event: row.openEvidence.source.eventId,
                        source: row.openEvidence.source.sourceRef,
                      })}
                    </p>
                    <p>{row.openEvidence.contractRef}</p>
                    <p>
                      {t(
                        '原开仓事实：{contracts}张 · 权利金 {gross} USD · 费用 {fees} USD · {date}',
                        {
                          contracts: row.openEvidence.contracts,
                          gross: ledgerCents(row.openEvidence.grossCents),
                          fees: ledgerCents(row.openEvidence.feesCents),
                          date: row.openEvidence.asOf,
                        },
                      )}
                    </p>
                    {row.openEvidence.relatedTradeId && (
                      <p>
                        {t('仅关联原交易：{id}；不会更改原交易状态。', {
                          id: row.openEvidence.relatedTradeId,
                        })}
                      </p>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="actions">
            {offset > 0 && (
              <button
                disabled={busy}
                onClick={() => {
                  void load(Math.max(0, offset - 50));
                }}
              >
                {t('上一页')}
              </button>
            )}
            {data.nextOffset !== null && (
              <button
                disabled={busy}
                onClick={() => {
                  void load(data.nextOffset!);
                }}
              >
                {t('下一页')}
              </button>
            )}
          </div>
          <Editor
            key={`${data.revision}:${offset}`}
            client={client}
            data={data}
            accountId={accountId}
            bindingRevision={bindingRevision}
            onSaved={onSaved}
          />
        </>
      )}
    </section>
  );
}
function Editor({
  client,
  data,
  accountId,
  bindingRevision,
  onSaved,
}: {
  client: ApiClient;
  data: LedgerOptionOpenContext;
  accountId: string;
  bindingRevision: number;
  onSaved(): Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [preview, setPreview] = useState<LedgerOptionOpenPreview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [client]);
  const access = {
    accountId,
    expectedBindingRevision: bindingRevision,
    allowedScopes: ['ledger', 'broker'],
  };
  async function prepare(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string): string => String(form.get(key) ?? '').trim();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      if (!/^\d+$/.test(text('openContracts')))
        throw new UiInputError('本次开仓张数须为明确正整数。');
      const parsed = LedgerOptionOpenInputSchema.safeParse({
        revision: data.revision,
        bindingRevision,
        symbol: data.symbol,
        strategy: text('openStrategy'),
        contractRef: text('openContractRef'),
        relatedTradeId: text('openRelatedTrade') || null,
        note: text('openNote'),
        source: {
          kind: 'HUMAN_RECONCILED',
          accountId,
          eventId: text('openEventId'),
          sourceRef: text('openSource'),
        },
        asOf: text('openDate'),
        contracts: Number(text('openContracts')),
        grossCents: correctionCents(text('openGross')),
        feesCents: correctionCents(text('openFees')),
      });
      if (!parsed.success)
        throw new UiInputError('请核对开仓日期、合约来源、张数、收入和费用；缺项不能补零。');
      const result = await client.write(
        '/api/human/ledger-option-open/preview',
        { ...access, input: parsed.data },
        LedgerOptionOpenPreviewSchema,
        'POST',
        controller.signal,
      );
      if (JSON.stringify(result.input) !== JSON.stringify(parsed.data))
        throw new UiInputError('开仓预览与本次输入不一致，请重新核对。');
      if (!controller.signal.aborted) setPreview(result);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!preview || form.get('openReviewed') !== 'on' || form.get('openActual') !== 'on') return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      await client.write(
        '/api/human/ledger-option-open/save',
        {
          ...access,
          input: {
            ...preview.input,
            digest: preview.digest,
            humanReviewed: true,
            actualOpeningConfirmed: true,
          },
        },
        LedgerOptionOpenResultSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setPreview(null);
        await onSaved();
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setPreview(null);
        setError(failure);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  if (!data.openingCoverage)
    return <p role="status">{t('新增实际开仓前，请先在期初范围入口核对截止日期和来源。')}</p>;
  return (
    <>
      <ErrorNotice error={error} />
      <form
        aria-label={t('实际开仓核对输入')}
        onSubmit={(e) => {
          void prepare(e);
        }}
        onChange={() => {
          request.current?.abort();
          setPreview(null);
          setBusy(false);
        }}
      >
        <fieldset disabled={busy}>
          <legend>{t('已完成开仓的事实与来源')}</legend>
          <label>
            {t('开仓策略')}
            <select name="openStrategy" required defaultValue="">
              <option value="">{t('请选择策略')}</option>
              <option value="CC">CC</option>
              <option value="CSP">CSP</option>
            </select>
          </label>
          <label>
            {t('已核对的合约标识或说明')}
            <input name="openContractRef" required maxLength={300} />
          </label>
          <label>
            {t('关联原交易编号（可选；不代表两腿同时完成）')}
            <input name="openRelatedTrade" maxLength={120} />
          </label>
          <label>
            {t('账户内唯一开仓事件编号')}
            <input name="openEventId" required maxLength={160} />
          </label>
          <label>
            {t('已核对的实际开仓来源')}
            <textarea name="openSource" required maxLength={500} />
          </label>
          <label>
            {t('实际开仓日期')}
            <input name="openDate" type="date" required />
          </label>
          <label>
            {t('本次开仓张数')}
            <input name="openContracts" inputMode="numeric" required />
          </label>
          <label>
            {t('本次实际开仓权利金（USD）')}
            <input name="openGross" inputMode="decimal" required />
          </label>
          <label>
            {t('本次实际开仓费用（USD，无费用填写0）')}
            <input name="openFees" inputMode="decimal" required />
          </label>
          <label>
            {t('开仓备注（可选）')}
            <textarea name="openNote" maxLength={2000} />
          </label>
          <button>{t('预览实际开仓与净现金变化')}</button>
        </fieldset>
      </form>
      {preview && (
        <section aria-label={t('实际开仓影响预览')}>
          <h4>{t('实际开仓影响预览')}</h4>
          <p>
            {t('本次记录 {contracts} 张 {strategy}；新记录 {id}', {
              contracts: preview.input.contracts,
              strategy: preview.input.strategy,
              id: preview.tradeId,
            })}
          </p>
          <p>{preview.input.contractRef}</p>
          {preview.input.relatedTradeId && (
            <p>
              {t('仅关联原交易：{id}；不会更改原交易状态。', { id: preview.input.relatedTradeId })}
            </p>
          )}
          <p>
            {t('本次净现金变化 {cash} USD；累计P由 {before} 变为 {after} USD。N与Q保持不变。', {
              cash: ledgerCents(preview.cash.netOptionCashCents),
              before: ledgerCents(preview.before.netOptionCashCents),
              after: ledgerCents(preview.after.netOptionCashCents),
            })}
          </p>
          <p>
            {preview.input.source.eventId} · {preview.input.source.sourceRef} · {preview.input.asOf}
          </p>
          <p>{t('预览只反映本人核对的现金流，不证明券商结算或资金可用。')}</p>
          <form
            onSubmit={(e) => {
              void save(e);
            }}
          >
            <fieldset disabled={busy}>
              <label className="check">
                <input type="checkbox" name="openReviewed" required />
                {t('我已核对期初范围、合约、张数、实际收入和费用')}
              </label>
              <label className="check">
                <input type="checkbox" name="openActual" required />
                {t('我确认卖出开仓已实际成交，来源与账户一致')}
              </label>
              <button>{t('确认记录实际开仓')}</button>
            </fieldset>
          </form>
        </section>
      )}
    </>
  );
}
