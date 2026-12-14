import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  LedgerOptionCloseContextSchema,
  LedgerOptionCloseInputSchema,
  LedgerOptionClosePreviewSchema,
  LedgerOptionCloseResultSchema,
} from '../../../../../packages/contracts/src/ledger-option-close.ts';
import type {
  LedgerOptionCloseContext,
  LedgerOptionClosePreview,
} from '../../../../../packages/contracts/src/ledger-option-close.ts';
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
export function LedgerOptionClose(props: Props): ReactNode {
  const t = useI18n();
  if (props.hidden) return <p>{t('金额隐藏期间不读取或预览实际平仓记录。')}</p>;
  if (!props.ready || !props.accountId)
    return <p>{t('记录实际买回前，请先核对当前版本账本的USD账户归属。')}</p>;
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
    <details className="ledger-option-close">
      <summary>{t('预览并记录 {symbol} 实际买回', { symbol: props.symbol })}</summary>
      <p>
        {t(
          '记录已实际完成的全部或部分合约买回。原权利金和原费用由你明确分配；新买回支出和新费用单独计入，不自动按张数分摊。',
        )}
      </p>
      <p>
        {t(
          '部分买回保存为已平仓与剩余未平仓两笔，原始历史和来源保留。此处不发送订单，不修改券商余额、持仓或税务成本。',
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
  const [data, setData] = useState<LedgerOptionCloseContext | null>(null);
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
        '/api/human/ledger-option-close/context',
        { ...access, input: { symbol, offset: nextOffset, limit: 50 } },
        LedgerOptionCloseContextSchema,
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
    <section aria-label={t('{symbol}实际买回工作区', { symbol })}>
      <ErrorNotice error={error} />
      <button
        disabled={busy}
        onClick={() => {
          void load();
        }}
      >
        {t('读取 {symbol} 平仓原记录', { symbol })}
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
                {row.closeEvidence && (
                  <p>
                    {t(' · 来源账户 {account} · 事件 {event} · {source}', {
                      account: row.closeEvidence.source.accountId,
                      event: row.closeEvidence.source.eventId,
                      source: row.closeEvidence.source.sourceRef,
                    })}
                  </p>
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
  data: LedgerOptionCloseContext;
  accountId: string;
  bindingRevision: number;
  onSaved(): Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [tradeId, setTradeId] = useState('');
  const [preview, setPreview] = useState<LedgerOptionClosePreview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [client]);
  const choices = data.trades.filter((row) => row.eligible);
  const trade = choices.find((row) => row.id === tradeId);
  const access = {
    accountId,
    expectedBindingRevision: bindingRevision,
    allowedScopes: ['ledger', 'broker'],
  };
  async function prepare(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!trade) return;
    const form = new FormData(event.currentTarget);
    const text = (key: string): string => String(form.get(key) ?? '').trim();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      if (!/^\d+$/.test(text('closeContracts')))
        throw new UiInputError('本次平仓张数须为明确正整数。');
      const parsed = LedgerOptionCloseInputSchema.safeParse({
        revision: data.revision,
        bindingRevision,
        symbol: data.symbol,
        tradeId,
        source: {
          kind: 'HUMAN_RECONCILED',
          accountId,
          eventId: text('closeEventId'),
          sourceRef: text('closeSource'),
        },
        asOf: text('closeDate'),
        contracts: Number(text('closeContracts')),
        openingGrossCents: correctionCents(text('closeOpeningGross')),
        openingFeesCents: correctionCents(text('closeOpeningFees')),
        buybackCents: correctionCents(text('closeBuyback')),
        closingFeesCents: correctionCents(text('closeFees')),
      });
      if (!parsed.success)
        throw new UiInputError('请核对平仓日期、来源、张数和四项金额；缺项不能补零。');
      const result = await client.write(
        '/api/human/ledger-option-close/preview',
        { ...access, input: parsed.data },
        LedgerOptionClosePreviewSchema,
        'POST',
        controller.signal,
      );
      if (JSON.stringify(result.input) !== JSON.stringify(parsed.data))
        throw new UiInputError('平仓预览与本次输入不一致，请重新核对。');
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
    if (!preview || form.get('closeReviewed') !== 'on' || form.get('closeActual') !== 'on') return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      await client.write(
        '/api/human/ledger-option-close/save',
        {
          ...access,
          input: {
            ...preview.input,
            digest: preview.digest,
            humanReviewed: true,
            actualBuybackConfirmed: true,
          },
        },
        LedgerOptionCloseResultSchema,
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
  if (!choices.length) return <p>{t('本页没有可买回的未平仓记录。计划交易不能记作实际成交。')}</p>;
  return (
    <>
      <ErrorNotice error={error} />
      <form
        aria-label={t('实际买回核对输入')}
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
          <legend>{t('已完成买回的事实与来源')}</legend>
          <label>
            {t('期权交易')}
            <select
              name="closeTradeId"
              required
              value={tradeId}
              onChange={(e) => setTradeId(e.target.value)}
            >
              <option value="">{t('请选择原交易')}</option>
              {choices.map((row) => (
                <option key={row.id} value={row.id}>
                  {t('{id} · {strategy} · {contracts}张', {
                    id: row.id,
                    strategy: row.strategy,
                    contracts: row.contracts,
                    status: row.status,
                    date: row.date,
                  })}
                </option>
              ))}
            </select>
          </label>
          {trade && (
            <p>
              {t('原记录：{contracts}张 · 权利金 {gross} USD · 费用 {fees} USD', {
                contracts: trade.contracts,
                gross: ledgerCents(trade.grossCents),
                fees: ledgerCents(trade.feesCents),
              })}
            </p>
          )}
          <label>
            {t('账户内唯一买回事件编号')}
            <input name="closeEventId" required maxLength={160} />
          </label>
          <label>
            {t('已核对的实际买回来源')}
            <textarea name="closeSource" required maxLength={500} />
          </label>
          <label>
            {t('实际买回日期')}
            <input name="closeDate" type="date" required />
          </label>
          <label>
            {t('本次买回张数')}
            <input name="closeContracts" inputMode="numeric" required />
          </label>
          <label>
            {t('分配给本次平仓的原权利金（USD）')}
            <input name="closeOpeningGross" inputMode="decimal" required />
          </label>
          <label>
            {t('分配给本次平仓的原费用（USD）')}
            <input name="closeOpeningFees" inputMode="decimal" required />
          </label>
          <label>
            {t('本次实际买回支出（USD，不含新费用）')}
            <input name="closeBuyback" inputMode="decimal" required />
          </label>
          <label>
            {t('本次新增买回费用（USD，无费用填写0）')}
            <input name="closeFees" inputMode="decimal" required />
          </label>
          <button disabled={!trade}>{t('预览平仓拆分与净现金变化')}</button>
        </fieldset>
      </form>
      {preview && (
        <section aria-label={t('实际买回影响预览')}>
          <h4>{t('实际买回影响预览')}</h4>
          <p>
            {t('本次关闭 {closed} 张，剩余 {remaining} 张；已关闭记录 {id}', {
              closed: preview.input.contracts,
              remaining: preview.remainingContracts,
              id: preview.closedTradeId,
            })}
          </p>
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
                <input type="checkbox" name="closeReviewed" required />
                {t('我已核对两笔的张数、旧金额分配及新增支出')}
              </label>
              <label className="check">
                <input type="checkbox" name="closeActual" required />
                {t('我确认买回已实际成交，来源与账户一致')}
              </label>
              <button>{t('确认记录实际买回')}</button>
            </fieldset>
          </form>
        </section>
      )}
    </>
  );
}
