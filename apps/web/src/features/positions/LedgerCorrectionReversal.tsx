import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import type { MessageKey } from '../../shared/messages.ts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  LedgerCorrectionReversalContextSchema,
  LedgerCorrectionReversalInputSchema,
  LedgerCorrectionReversalPreviewSchema,
  LedgerCorrectionReversalResultSchema,
} from '../../../../../packages/contracts/src/ledger-correction-reversal.ts';
import type {
  LedgerCorrectionReversalContext,
  LedgerCorrectionReversalPreview,
} from '../../../../../packages/contracts/src/ledger-correction-reversal.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { ledgerCents } from './OpeningCoverageEditor.tsx';
const labels: Readonly<Record<string, MessageKey>> = {
  shares: 'Q · 股数',
  nominalCostCents: 'N · 名义总成本',
  openingNetCents: '期初净权利金',
  asOf: '持仓日期',
  note: '备注',
  grossCents: '整笔卖出权利金',
  buybackCents: '整笔买回支出',
  feesCents: '整笔期权费用',
  date: '原交易日期',
};
function display(field: string, value: string | number): string {
  return field.endsWith('Cents') && typeof value === 'number'
    ? `${ledgerCents(value)} USD`
    : String(value);
}
/** Mounted only within the explicitly permitted, visible symbol workspace. */
export function LedgerCorrectionReversal({
  client,
  symbol,
  onSaved,
}: {
  client: ApiClient;
  symbol: string;
  onSaved(): Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [context, setContext] = useState<LedgerCorrectionReversalContext | null>(null);
  const [preview, setPreview] = useState<LedgerCorrectionReversalPreview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [client, symbol]);
  function invalidate(): void {
    request.current?.abort();
    setPreview(null);
    setError(null);
    setBusy(false);
    setSaved(false);
  }
  async function load(): Promise<void> {
    invalidate();
    setContext(null);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const value = await client.write(
        '/api/human/ledger-corrections/reversal/context',
        { input: { symbol }, allowedScopes: ['ledger'] },
        LedgerCorrectionReversalContextSchema,
        'POST',
        controller.signal,
      );
      if (value.symbol !== symbol) throw new UiInputError('撤销范围与当前标的不符。');
      if (!controller.signal.aborted) setContext(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function inspect(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!context?.candidate) return;
    const form = new FormData(event.currentTarget);
    invalidate();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const parsed = LedgerCorrectionReversalInputSchema.safeParse({
        symbol,
        revision: context.revision,
        sourceEventId: context.candidate.eventId,
        reason: form.get('reason'),
        sourceRef: form.get('sourceRef'),
      });
      if (!parsed.success)
        throw new UiInputError('请填写有效的撤销原因与来源，并重新读取当前更正。');
      const input = parsed.data;
      const value = await client.write(
        '/api/human/ledger-corrections/reversal/preview',
        { input, allowedScopes: ['ledger'] },
        LedgerCorrectionReversalPreviewSchema,
        'POST',
        controller.signal,
      );
      if (JSON.stringify(value.input) !== JSON.stringify(input))
        throw new UiInputError('撤销预览与当前输入不一致。');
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
      setError(new UiInputError('请本人核对撤销差异。'));
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      await client.write(
        '/api/human/ledger-corrections/reversal/save',
        {
          input: { ...preview.input, digest: preview.digest, humanReviewed: true },
          allowedScopes: ['ledger'],
        },
        LedgerCorrectionReversalResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setContext(null);
      setPreview(null);
      setSaved(true);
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
  return (
    <section aria-label={t('{symbol}撤销最近更正', { symbol })}>
      <h3>{t('撤销最近一次账本更正')}</h3>
      <p>
        {t(
          '仅限当前账本最新变更就是该标的的人工更正。之后有任何账本变更，请重新读取并另行预览更正；这里不会恢复整库或删除原事件，也不撤销券商交易。',
        )}
      </p>
      <ErrorNotice error={error} />
      <button
        disabled={busy}
        onClick={() => {
          void load();
        }}
      >
        {t('读取可撤销的最近更正')}
      </button>
      {busy && <p role="status">{t('正在核对更正事件与固定版本…')}</p>}
      {saved && <p role="status">{t('已追加撤销更正记录，原更正与历史保留。')}</p>}
      {context && !context.candidate && (
        <p role="status">
          {t('当前版本没有可直接撤销的该标的更正。请使用人工更正流程核对当前值。')}
        </p>
      )}
      {context?.candidate && (
        <>
          <p>
            {t('账本版本 {revision} · 原更正时间 {at}', {
              revision: context.revision,
              at: context.candidate.createdAt,
            })}
          </p>
          <p>
            {t('原更正：{kind} · 原因 {reason} · 来源 {source}', {
              kind: context.candidate.correction.kind === 'POSITION' ? t('持仓') : t('期权现金流'),
              reason: context.candidate.correction.reason,
              source: context.candidate.correction.sourceRef,
            })}
          </p>
          <form
            aria-label={t('{symbol}撤销更正原因', { symbol })}
            onChange={invalidate}
            onSubmit={(event) => {
              void inspect(event);
            }}
          >
            <fieldset disabled={busy}>
              <legend>{t('撤销依据')}</legend>
              <label>
                {t('撤销原因')}
                <input name="reason" maxLength={500} required />
              </label>
              <label>
                {t('重新核对的来源')}
                <input name="sourceRef" maxLength={500} required />
              </label>
              <button type="submit">{t('预览撤销更正差异')}</button>
            </fieldset>
          </form>
        </>
      )}
      {preview && (
        <section aria-label={t('{symbol}撤销更正差异', { symbol })}>
          <p>
            {t('撤销原因：{reason} · 来源：{source}', {
              reason: preview.input.reason,
              source: preview.input.sourceRef,
            })}
          </p>
          <div
            className="table-scroll"
            role="region"
            tabIndex={0}
            aria-label={t('撤销更正差异，可左右滚动')}
          >
            <table>
              <thead>
                <tr>
                  <th>{t('字段')}</th>
                  <th>{t('当前值')}</th>
                  <th>{t('恢复为原更正前')}</th>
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
            {t('P · 累计净期权现金流：{before} → {after} USD。', {
              before: ledgerCents(preview.before.netOptionCashCents),
              after: ledgerCents(preview.after.netOptionCashCents),
            })}
          </p>
          <p>
            {t(
              '保存将追加新版本及撤销审计，原始更正保留。保存后账户归属需重新核对，不代表券商事实或资金变化。',
            )}
          </p>
          <form
            aria-label={t('{symbol}人工撤销更正确认', { symbol })}
            onSubmit={(event) => {
              void save(event);
            }}
          >
            <label className="check">
              <input type="checkbox" name="reviewed" required disabled={busy} />
              {t('我已核对原更正、当前值、恢复值与来源，确认追加撤销记录')}
            </label>
            <button type="submit" disabled={busy}>
              {t('人工确认撤销最近更正')}
            </button>
          </form>
        </section>
      )}
    </section>
  );
}
