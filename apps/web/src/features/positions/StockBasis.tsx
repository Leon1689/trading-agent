import { useState, type FormEvent, type ReactNode } from 'react';
import {
  StockBasisInputSchema,
  StockBasisPreviewSchema,
  StockBasisResultSchema,
  type StockBasisPreview,
} from '../../../../../packages/contracts/src/stock-basis.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { StockCostCard } from './StockCostPanel.tsx';

export function StockBasis({
  client,
  revision,
  initialSymbol,
  onSaved,
}: {
  client: ApiClient;
  revision: number;
  initialSymbol?: string;
  onSaved: () => Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [preview, setPreview] = useState<StockBasisPreview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function calculate(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const value = (name: string): string => String(data.get(name) ?? '').trim();
    setBusy(true);
    setPreview(null);
    setError(null);
    try {
      const parsed = StockBasisInputSchema.safeParse({
        revision,
        currency: 'USD',
        symbol: value('basisTicker').toUpperCase(),
        shares: value('basisShares'),
        nominalCost: value('basisTotal'),
        openingNetPremium: value('basisNet'),
        asOf: value('basisDate'),
        throughDate: value('basisThrough'),
        sourceRef: value('basisSource'),
      });
      if (!parsed.success)
        throw new UiInputError('请核对代码、股数、日期和美元总额，金额最多两位小数。');
      setPreview(
        await client.write('/api/human/stock-costs/preview', parsed.data, StockBasisPreviewSchema),
      );
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (!preview || busy) return;
    const data = new FormData(e.currentTarget);
    if (data.get('basisReviewed') !== 'on' || data.get('basisCovered') !== 'on') return;
    setBusy(true);
    setError(null);
    try {
      await client.write(
        '/api/human/stock-costs/save',
        { ...preview.input, digest: preview.digest, humanReviewed: true, coverageConfirmed: true },
        StockBasisResultSchema,
      );
      setPreview(null);
      await onSaved();
    } catch (failure) {
      setError(failure);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="stock-basis" open={!!initialSymbol || undefined}>
      <summary>{t('首次记录股票持仓')}</summary>
      <p>
        {t(
          '按同一账户和股票填写剩余名义总成本。期初净额要包含截止日当天及以前的全部期权收支和费用，之后的明细再逐笔记录。',
        )}
      </p>
      <form onSubmit={(e) => void calculate(e)} onChange={() => setPreview(null)}>
        <fieldset disabled={busy} className="form-grid">
          <label>
            {t('股票代码')}
            <input
              required
              name="basisTicker"
              defaultValue={initialSymbol}
              readOnly={!!initialSymbol}
              maxLength={24}
              placeholder="AAPL"
            />
          </label>
          <label>
            {t('剩余股数')}
            <input required name="basisShares" inputMode="decimal" />
          </label>
          <label>
            {t('剩余股票总成本')} · USD
            <input required name="basisTotal" inputMode="decimal" />
          </label>
          <label>
            {t('累计期权净额，净支出填负数')} · USD
            <input required name="basisNet" />
          </label>
          <label>
            {t('持股基准日')}
            <input required name="basisDate" type="date" />
          </label>
          <label>
            {t('期初覆盖至')}
            <input required name="basisThrough" type="date" />
          </label>
          <label>
            {t('核对依据')}
            <input required name="basisSource" maxLength={300} />
          </label>
        </fieldset>
        <button disabled={busy} type="submit">
          {t('预览个人成本')}
        </button>
      </form>
      <ErrorNotice error={error} />
      {preview && (
        <form onSubmit={(e) => void save(e)} key={preview.digest}>
          <StockCostCard symbol={preview.input.symbol} cost={preview.cost} />
          <p>
            {preview.input.asOf} · {t('期初覆盖至')} {preview.input.throughDate} ·{' '}
            {preview.input.sourceRef}
          </p>
          <label className="check">
            <input type="checkbox" name="basisReviewed" required />
            {t('我已核对股票、股数和剩余名义总成本。')}
          </label>
          <label className="check">
            <input type="checkbox" name="basisCovered" required />
            {t('期初净额已包含截至所选日期的全部期权收支，未重复计算。')}
          </label>
          <button disabled={busy} type="submit">
            {t('保存到个人账本')}
          </button>
        </form>
      )}
    </details>
  );
}
