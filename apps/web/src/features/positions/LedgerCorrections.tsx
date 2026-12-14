import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import type { MessageKey } from '../../shared/messages.ts';
import { LedgerCorrectionReversal } from './LedgerCorrectionReversal.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  LedgerCorrectionContextSchema,
  LedgerCorrectionPreviewSchema,
  LedgerCorrectionResultSchema,
} from '../../../../../packages/contracts/src/ledger-correction.ts';
import type {
  LedgerCorrectionContext,
  LedgerCorrectionPreview,
} from '../../../../../packages/contracts/src/ledger-correction.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { ledgerCents } from './OpeningCoverageEditor.tsx';
import { correctionFromForm } from './ledger-correction-input.ts';

interface Props {
  client: ApiClient;
  symbol: string;
  hidden: boolean;
  onSaved(): Promise<void>;
}
export function LedgerCorrections(props: Props): ReactNode {
  const t = useI18n();
  if (props.hidden) return <p>{t('金额隐藏期间不读取或编辑账本更正资料。')}</p>;
  return <Workspace key={props.symbol} {...props} />;
}
function Workspace({ client, symbol, onSaved }: Props): ReactNode {
  const t = useI18n();
  const [permissionClient, setPermissionClient] = useState<ApiClient | null>(null);
  const allowed = permissionClient === client;
  return (
    <details className="ledger-correction">
      <summary>{t('预览并更正 {symbol} 已记录账本', { symbol })}</summary>
      <p>
        {t(
          '仅更正本人已核对的个人USD账本，不读取券商数据，不改变券商成本，不伪造交易或交割。先比较原值和新值，写明原因与来源，再人工保存。保存后账户归属需要重新核对。',
        )}
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={allowed}
          onChange={(event) => setPermissionClient(event.target.checked ? client : null)}
        />
        {t('允许本次读取并核对该标的私人账本；这不是下单授权')}
      </label>
      {allowed && <Records key={symbol} client={client} symbol={symbol} onSaved={onSaved} />}
    </details>
  );
}
function Records({ client, symbol, onSaved }: Omit<Props, 'hidden'>): ReactNode {
  const t = useI18n();
  const [data, setData] = useState<LedgerCorrectionContext | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [client]);
  async function load(offset = 0): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setData(null);
    setError(null);
    setBusy(true);
    try {
      const value = await client.write(
        '/api/human/ledger-corrections/context',
        { input: { symbol, offset, limit: 50 }, allowedScopes: ['ledger'] },
        LedgerCorrectionContextSchema,
        'POST',
        controller.signal,
      );
      if (value.symbol !== symbol) throw new UiInputError('返回标的与当前选择不符。');
      if (!controller.signal.aborted) setData(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section aria-label={t('{symbol}账本更正工作区', { symbol })}>
      <LedgerCorrectionReversal client={client} symbol={symbol} onSaved={onSaved} />
      <ErrorNotice error={error} />
      <button
        disabled={busy}
        onClick={() => {
          void load();
        }}
      >
        {t('读取 {symbol} 更正原值', { symbol })}
      </button>
      {busy && <p role="status">{t('正在读取账本版本…')}</p>}
      {data && (
        <>
          <p>
            {t(
              '固定账本版本 {revision} · 本页 {count} / 全部 {total} 笔期权记录。原合约标识、张数、策略、状态和交割记录不由此表修改。',
              { revision: data.revision, count: data.trades.length, total: data.total },
            )}
          </p>
          <CorrectionEditor
            key={`${data.revision}:${data.trades[0]?.id ?? 'empty'}`}
            client={client}
            data={data}
            onSaved={onSaved}
          />
          {data.nextOffset !== null && (
            <button
              onClick={() => {
                void load(data.nextOffset!);
              }}
            >
              {t('读取后续期权记录')}
            </button>
          )}
        </>
      )}
    </section>
  );
}
function CorrectionEditor({
  client,
  data,
  onSaved,
}: {
  client: ApiClient;
  data: LedgerCorrectionContext;
  onSaved(): Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [target, setTarget] = useState(data.position ? 'POSITION' : '');
  return (
    <>
      <label>
        {t('更正对象')}
        <select value={target} onChange={(event) => setTarget(event.target.value)}>
          <option value="">{t('请选择已有记录')}</option>
          {data.position && <option value="POSITION">{t('持仓N/Q与期初净权利金')}</option>}
          {data.trades.map((trade) => (
            <option key={trade.id} value={`TRADE:${trade.id}`}>
              {trade.id} · {trade.strategy} · {trade.status} · {trade.date}
            </option>
          ))}
        </select>
      </label>
      {target && (
        <CorrectionForm
          key={target}
          client={client}
          data={data}
          target={target}
          onSaved={onSaved}
        />
      )}
    </>
  );
}
const labels: Readonly<Record<string, MessageKey>> = {
  shares: 'Q · 股数',
  nominalCostCents: 'N · 名义总成本',
  openingNetCents: '期初净权利金',
  asOf: '持仓日期',
  grossCents: '整笔卖出权利金',
  buybackCents: '整笔买回支出',
  feesCents: '整笔期权费用',
  date: '原交易日期',
  note: '备注',
};
function display(field: string, value: string | number): string {
  return field.endsWith('Cents') && typeof value === 'number'
    ? `${ledgerCents(value)} USD`
    : String(value);
}
function CorrectionForm({
  client,
  data,
  target,
  onSaved,
}: {
  client: ApiClient;
  data: LedgerCorrectionContext;
  target: string;
  onSaved(): Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [preview, setPreview] = useState<LedgerCorrectionPreview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [client]);
  function invalidate(): void {
    request.current?.abort();
    setPreview(null);
    setError(null);
    setBusy(false);
  }
  async function inspect(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    invalidate();
    const form = new FormData(event.currentTarget);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const input = correctionFromForm(form, data, target);
      const value = await client.write(
        '/api/human/ledger-corrections/preview',
        { input, allowedScopes: ['ledger'] },
        LedgerCorrectionPreviewSchema,
        'POST',
        controller.signal,
      );
      if (JSON.stringify(value.input) !== JSON.stringify(input))
        throw new UiInputError('预览与当前输入不一致，请重新读取。');
      if (!controller.signal.aborted) setPreview(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!preview) return;
    if (new FormData(event.currentTarget).get('reviewed') !== 'on') {
      setError(new UiInputError('请本人核对前后差异。'));
      return;
    }
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      await client.write(
        '/api/human/ledger-corrections/save',
        {
          input: { ...preview.input, digest: preview.digest, humanReviewed: true },
          allowedScopes: ['ledger'],
        },
        LedgerCorrectionResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setPreview(null);
      await onSaved();
    } catch (failure) {
      if (!controller.signal.aborted) {
        setPreview(null);
        setError(failure);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const position = target === 'POSITION' ? data.position : null;
  const trade = data.trades.find((row) => `TRADE:${row.id}` === target);
  return (
    <div>
      <ErrorNotice error={error} />
      <form
        aria-label={t('{symbol}更正输入', { symbol: data.symbol })}
        onChange={invalidate}
        onSubmit={(event) => {
          void inspect(event);
        }}
      >
        <fieldset disabled={busy}>
          <legend>{t('原值预填；所有金额都是整笔USD')}</legend>
          {position && (
            <>
              <label>
                {t('Q · 股数')}
                <input name="shares" inputMode="decimal" defaultValue={position.shares} required />
              </label>
              <label>
                {t('N · 名义总成本（USD）')}
                <input
                  name="nominalCost"
                  inputMode="decimal"
                  defaultValue={ledgerCents(position.nominalCostCents)}
                  required
                />
              </label>
              <label>
                {t('期初净权利金（USD，可为负）')}
                <input
                  name="openingNet"
                  inputMode="decimal"
                  defaultValue={ledgerCents(position.openingNetCents)}
                  required
                />
              </label>
              <label>
                {t('持仓日期')}
                <input name="asOf" type="date" defaultValue={position.asOf} required />
              </label>
            </>
          )}
          {trade && (
            <>
              <label>
                {t('整笔卖出权利金（USD）')}
                <input
                  name="gross"
                  inputMode="decimal"
                  defaultValue={ledgerCents(trade.grossCents)}
                  required
                />
              </label>
              <label>
                {t('整笔买回支出（USD）')}
                <input
                  name="buyback"
                  inputMode="decimal"
                  defaultValue={ledgerCents(trade.buybackCents)}
                  required
                />
              </label>
              <label>
                {t('整笔期权费用（USD）')}
                <input
                  name="fees"
                  inputMode="decimal"
                  defaultValue={ledgerCents(trade.feesCents)}
                  required
                />
              </label>
              <label>
                {t('原交易日期')}
                <input name="date" type="date" defaultValue={trade.date} required />
              </label>
            </>
          )}
          <label>
            {t('备注')}
            <input name="note" maxLength={500} defaultValue={position?.note ?? trade?.note ?? ''} />
          </label>
          <label>
            {t('更正原因')}
            <input name="reason" maxLength={500} required />
          </label>
          <label>
            {t('已核对的来源记录')}
            <input
              name="sourceRef"
              maxLength={500}
              required
              placeholder={t('对账单/报告编号；不要填写密钥')}
            />
          </label>
          <button type="submit">{t('预览账本更正差异')}</button>
        </fieldset>
      </form>
      {preview && (
        <section aria-label={t('{symbol}账本更正差异', { symbol: data.symbol })}>
          <p>
            {t('账本版本 {revision} · {reason} · 来源 {source}', {
              revision: preview.input.revision,
              reason: preview.input.reason,
              source: preview.input.sourceRef,
            })}
          </p>
          <div
            className="table-scroll"
            role="region"
            aria-label={t('更正前后差异，可左右滚动')}
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>{t('字段')}</th>
                  <th>{t('更正前')}</th>
                  <th>{t('更正后')}</th>
                </tr>
              </thead>
              <tbody>
                {preview.differences.map((row) => (
                  <tr key={row.field}>
                    <td>{labels[row.field] ? t(labels[row.field]!) : row.field}</td>
                    <td>{display(row.field, row.before)}</td>
                    <td>{display(row.field, row.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            {t(
              'P · 累计净期权现金流：{before} → {after} USD。N和Q只按已核对的持仓输入变更；此处不自动推算成交、交割、券商余额或税务成本。',
              {
                before: ledgerCents(preview.before.netOptionCashCents),
                after: ledgerCents(preview.after.netOptionCashCents),
              },
            )}
          </p>
          <p>
            {t(
              '保存会追加不可变历史和更正审计；不删除旧证据。更正不是新成交，不提交订单。来源与原因保存在私人账本事件中。',
            )}
          </p>
          <form
            aria-label={t('{symbol}人工更正确认', { symbol: data.symbol })}
            onSubmit={(event) => {
              void save(event);
            }}
          >
            <label className="check">
              <input name="reviewed" type="checkbox" required disabled={busy} />
              {t('我已核对原值、新值、期初范围和来源，人工保存本次账本更正')}
            </label>
            <button type="submit" disabled={busy}>
              {t('人工确认保存账本更正')}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
