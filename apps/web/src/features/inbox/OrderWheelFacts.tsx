import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { WheelCollateralView } from '../../../../../packages/contracts/src/wheel-collateral.ts';
import type { WheelBrief } from '../../../../../packages/contracts/src/wheel-brief.ts';
import type { ApiClient } from '../../shared/api.ts';
import { AccountWheelFacts } from '../../shared/WheelDelta.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { useI18n } from '../../shared/i18n.tsx';

/** Read-only companion to human review. No fields here are submitted as order evidence. */
export function OrderWheelFacts({
  client,
  accountId,
  symbol,
  currency,
  view,
}: {
  client: ApiClient;
  accountId: string;
  symbol: string;
  currency: string;
  view: Extract<WheelCollateralView, { status: 'READY' }>;
}): ReactNode {
  const t = useI18n();
  const [allowed, setAllowed] = useState(false);
  const [report, setReport] = useState<WheelBrief | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function clear(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setReport(null);
    setError(null);
  }
  async function load(): Promise<void> {
    if (!allowed || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const result = await client.write(
        '/api/tasks/assess_position',
        {
          input: { accountId, symbol, snapshotId: view.binding.id },
          allowedScopes: ['broker', 'ledger', 'compute'],
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      const brief = result.task === 'assess_position' ? result.data?.accountWheel : null;
      if (
        !brief ||
        brief.snapshotId !== view.binding.id ||
        brief.accountId !== accountId ||
        brief.asOf !== view.binding.asOf ||
        brief.source !== view.source
      )
        throw new UiInputError('无法匹配本次拟单的账户快照，请重新读取。');
      const holdings = brief.holdings.filter(
        (row) =>
          row.symbol === symbol &&
          row.currency === currency &&
          row.delta?.mode === view.binding.mode,
      );
      if (holdings.length !== 1) throw new UiInputError('无法匹配本次拟单的账户快照，请重新读取。');
      setReport({ ...brief, holdings });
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
    <section aria-label={t('拟单持仓核对')}>
      <label className="check">
        <input
          type="checkbox"
          checked={allowed}
          onChange={(event) => {
            clear();
            setAllowed(event.target.checked);
          }}
        />
        {t('允许读取此固定快照和个人账本并计算敞口')}
      </label>
      {allowed && (
        <>
          <button type="button" disabled={busy} onClick={() => void load()}>
            {t('核对拟单前的个人成本与净 Delta')}
          </button>
          <p className="fine-print">{t('仅供核对当前持仓。人工填写的证据和确认状态保持不变。')}</p>
          <ErrorNotice error={error} />
          {report && <AccountWheelFacts value={report} />}
        </>
      )}
    </section>
  );
}
