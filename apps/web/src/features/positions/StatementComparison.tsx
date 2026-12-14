import { AccountRiskFields } from './AccountRiskFields.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, FormEvent } from 'react';
import { StatementComparisonReportSchema } from '../../../../../packages/contracts/src/statement-comparison.ts';
import type { AccountComparisonReport } from '../../../../../packages/contracts/src/account-comparison.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { AccountComparisonView } from './AccountComparisonView.tsx';
import { accountRiskInput } from './account-risk-input.ts';
import { UiInputError } from '../../shared/input-error.ts';
import { statementInput } from './account-comparison-input.ts';

function template(): string {
  const asOf = '2026-03-08T20:00:00Z';
  return JSON.stringify(
    {
      settings: {
        baseCurrency: 'USD',
        timeZone: 'America/New_York',
        fx: [{ from: 'EUR', to: 'USD', rate: '1.2', asOf, source: 'Example FX' }],
        identities: [
          {
            accountId: 'A',
            instrumentId: 'stock1',
            assetId: 'Example-1',
            source: 'Example identity',
          },
        ],
      },
      current: [
        {
          id: 'example-a',
          accountId: 'A',
          custodyAccountId: 'A1',
          source: 'Example A',
          environment: 'LOCAL_SIM',
          asOf,
          receivedAt: asOf,
          positions: [
            {
              instrumentId: 'stock1',
              assetClass: 'STOCK',
              symbol: 'TEST',
              currency: 'USD',
              quantity: '2',
              marketValue: '5',
            },
          ],
          cash: [{ currency: 'USD', cash: '1' }],
        },
        {
          id: 'example-b',
          accountId: 'B',
          custodyAccountId: 'B1',
          source: 'Example B',
          environment: 'LOCAL_SIM',
          asOf,
          receivedAt: asOf,
          positions: [],
          cash: [{ currency: 'EUR', cash: '2' }],
        },
      ],
    },
    null,
    2,
  );
}
export function StatementComparison({ client }: { client: ApiClient }): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [result, setResult] = useState<AccountComparisonReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function reset(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setResult(null);
    setError(null);
    setAllowed(false);
  }
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!allowed || request.current) return;
    const form = new FormData(event.currentTarget);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setResult(null);
    setError(null);
    try {
      const material = statementInput(String(form.get('statementMaterial') ?? ''));
      const risk = accountRiskInput(form);
      if (risk && material.settings.risk)
        throw new UiInputError('请只在表单或对账单中提供一组风险假设。');
      if (risk) material.settings.risk = risk;
      const value = await client.write(
        '/api/positions/statement-comparison',
        { material, completeAtStatedTimes: true, allowedScopes: ['portfolio', 'compute'] },
        StatementComparisonReportSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setResult(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <section className="result-section account-comparison">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          reset();
          setOpen(!open);
        }}
      >
        {open ? t('清空并收起对账单') : t('用本人提供的对账单核对')}
      </button>
      {open && (
        <>
          <p>
            {t(
              '独立分析 2–20 个账户的完整材料。只发给本地服务计算，无需连接券商，不保存为账户快照。建议使用别名，勿粘贴密钥。',
            )}
          </p>
          <details>
            <summary>{t('查看合成格式示例（不会自动填入）')}</summary>
            <p>
              {t(
                '每个账户指定唯一的托管账户标识。对照两期时增加与 current 格式相同的 previous 数组，并补齐两期的汇率和映射。',
              )}
            </p>
            <p>
              {t(
                '支持 STOCK、ETF 和标准 OPTION。期权另填 underlyingSymbol、expiration、strike、right、deliverableShares、multiplier 和 adjusted。方向填 CALL 或 PUT，调整标记填 false。',
              )}
            </p>
            <pre>{template()}</pre>
          </details>
          <form onSubmit={(event) => void submit(event)}>
            <label>
              {t('完整对账单材料 JSON')}
              <textarea
                name="statementMaterial"
                rows={8}
                required
                spellCheck={false}
                autoComplete="off"
                onChange={reset}
              />
            </label>
            <div onChange={reset}>
              <AccountRiskFields statement />
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={allowed}
                onChange={(event) => {
                  reset();
                  setAllowed(event.target.checked);
                }}
              />
              {t('我已核对各账户的持仓和现金完整且对应所列时点，允许本次私人持仓分析与计算。')}
            </label>
            <button className="primary" type="submit" disabled={!allowed || busy}>
              {busy ? t('正在核对固定快照…') : t('计算对账单合计')}
            </button>
          </form>
          <ErrorNotice error={error} />
          {result && <AccountComparisonView value={result} hidden={false} />}
        </>
      )}
    </section>
  );
}
