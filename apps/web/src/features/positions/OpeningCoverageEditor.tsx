import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  OpeningCoverageInputSchema,
  OpeningCoveragePreviewSchema,
  OpeningCoverageResultSchema,
} from '../../../../../packages/contracts/src/ledger-opening-editor.ts';
import type {
  OpeningCoverageInput,
  OpeningCoveragePreview,
} from '../../../../../packages/contracts/src/ledger-opening-editor.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';

export function ledgerCents(value: number): string {
  const cents = BigInt(value);
  const absolute = cents < 0n ? -cents : cents;
  return `${cents < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}
interface Props {
  client: ApiClient;
  symbol: string;
  revision: number;
  coverage?: OpeningCoverageInput['coverage'] | null;
  hidden: boolean;
  onSaved(): Promise<void>;
}
export function OpeningCoverageEditor(props: Props): ReactNode {
  const t = useI18n();
  if (props.hidden) return <p>{t('金额隐藏期间不展示或编辑期初现金流范围。')}</p>;
  return <Editor key={`${props.symbol}:${props.revision}`} {...props} />;
}
function Editor({ client, symbol, revision, coverage, onSaved }: Props): ReactNode {
  const t = useI18n();
  const [preview, setPreview] = useState<OpeningCoveragePreview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    setPreview(null);
    setError(null);
    setBusy(false);
    return () => request.current?.abort();
  }, [client]);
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
      const parsed = OpeningCoverageInputSchema.safeParse({
        symbol,
        revision,
        coverage: {
          throughDate: String(form.get('throughDate') ?? ''),
          scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
          sourceRef: String(form.get('sourceRef') ?? '').trim(),
        },
      });
      if (!parsed.success)
        throw new UiInputError('请核对有效截止日期和已核对来源，缺项不能自动补值。');
      const input = parsed.data;
      const result = await client.write(
        '/api/human/ledger-opening/preview',
        input,
        OpeningCoveragePreviewSchema,
        'POST',
        controller.signal,
      );
      if (
        result.symbol !== symbol ||
        result.revision !== revision ||
        result.after.throughDate !== input.coverage.throughDate ||
        result.after.scope !== input.coverage.scope ||
        result.after.sourceRef !== input.coverage.sourceRef
      )
        throw new UiInputError('预览响应与当前标的、版本或输入不一致，请重新核对。');
      if (!controller.signal.aborted) setPreview(result);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!preview) return;
    const form = new FormData(event.currentTarget);
    if (form.get('reviewed') !== 'on') {
      setError(new UiInputError('请本人核对差异和期初净额。'));
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      await client.write(
        '/api/human/ledger-opening/save',
        {
          symbol,
          revision: preview.revision,
          coverage: preview.after,
          digest: preview.digest,
          humanReviewed: true,
        },
        OpeningCoverageResultSchema,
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
  return (
    <details className="opening-coverage-editor">
      <summary>{t('核对或修改 {symbol} 期初现金流范围', { symbol })}</summary>
      <p>
        {t(
          '只修改已记录期初净权利金的覆盖声明，不修改金额、股数或交易。截止日包含当天，范围为该标的全部历史期权现金流。保存使旧账户归属版本失效，之后需重新核对；这不是券商确认或下单。',
        )}
      </p>
      <p>
        {t(
          '不能缩短已有范围，也不能覆盖已记录交易。需要修正净额或历史交易时，先进行完整账本核对；零净额不代表没有历史现金流。',
        )}
      </p>
      <ErrorNotice error={error} />
      <form
        aria-label={t('{symbol}期初范围预览', { symbol })}
        onChange={invalidate}
        onSubmit={(event) => {
          void inspect(event);
        }}
      >
        <label>
          {t('现金流覆盖截止日（含当日）')}
          <input
            name="throughDate"
            type="date"
            required
            defaultValue={coverage?.throughDate ?? ''}
          />
        </label>
        <label>
          {t('已核对的来源记录')}
          <input
            name="sourceRef"
            required
            maxLength={300}
            defaultValue={coverage?.sourceRef ?? ''}
            placeholder={t('例如本人核对的对账单编号；不要填写密钥')}
          />
        </label>
        <button type="submit" disabled={busy}>
          {t('预览期初范围差异')}
        </button>
      </form>
      {preview && (
        <section aria-label={t('{symbol}期初范围差异', { symbol })}>
          <p>
            {t('固定账本版本 {revision} · 持仓日期 {date}', {
              revision: preview.revision,
              date: preview.positionAsOf,
            })}
          </p>
          <dl>
            <dt>{t('原范围')}</dt>
            <dd>
              {preview.before
                ? t('{date}（含当日）· {source}', {
                    date: preview.before.throughDate,
                    source: preview.before.sourceRef,
                  })
                : t('未声明；不代表历史现金流为零')}
            </dd>
            <dt>{t('新范围')}</dt>
            <dd>
              {t('{date}（含当日）· 全部期权现金流 · {source}', {
                date: preview.after.throughDate,
                source: preview.after.sourceRef,
              })}
            </dd>
            <dt>{t('保持的期初净权利金')}</dt>
            <dd>{ledgerCents(preview.unchanged.openingNetCents)} USD</dd>
            <dt>{t('保持的 N / Q')}</dt>
            <dd>
              {t('{cost} USD / {shares} 股', {
                cost: ledgerCents(preview.unchanged.nominalCostCents),
                shares: preview.unchanged.shares,
              })}
            </dd>
            <dt>{t('保持的本标的交易记录')}</dt>
            <dd>{t('{count} 条记录', { count: preview.unchanged.tradeCount })}</dd>
          </dl>
          <form
            aria-label={t('{symbol}期初范围人工确认', { symbol })}
            onSubmit={(event) => {
              void save(event);
            }}
          >
            <label className="check">
              <input name="reviewed" type="checkbox" required />
              {t(
                '我已核对期初净额完整覆盖上述范围，来源正确，现有金额无需修改；这是账本声明确认。',
              )}
            </label>
            <button type="submit" disabled={busy}>
              {t('人工确认保存期初范围')}
            </button>
          </form>
        </section>
      )}
    </details>
  );
}
