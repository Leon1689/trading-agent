import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  matchesMonitorSession,
  MonitorSessionReportSchema,
  MonitorSessionRequestSchema,
} from '../../../../../packages/contracts/src/strategy-session.ts';
import type {
  MonitorSessionReport,
  MonitorObservation,
} from '../../../../../packages/contracts/src/strategy-session.ts';
import { onBrokerReadChange } from '../../shared/broker-read-events.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import type { MessageKey } from '../../shared/messages.ts';
import { MonitorFailureNotice } from './MonitorFailureNotice.tsx';
const labels: Record<MonitorObservation['status'], MessageKey> = {
  PAPER_REPORTED: '网关报告已选中此 PAPER 账户',
  NOT_PAPER: '网关报告当前账户为非 PAPER，禁止执行',
  NOT_LISTED: '网关未列出此监控账户',
  NOT_SELECTED: '网关选中了其他账户',
  SYNTHETIC: '合成数据环境，未连接券商核验',
  READ_UNCONFIGURED: '缺少此账户的 IBKR 只读配置',
  GATEWAY_MISMATCH: '只读与模拟执行网关不同，无法核验',
};
export function MonitorObservationView({ report }: { report: MonitorSessionReport }): ReactNode {
  const t = useI18n();
  const { observation } = report;
  return (
    <div role="status">
      <strong>{t(labels[observation.status])}</strong>
      {observation.source === 'IBKR_ISERVER_ACCOUNTS' && (
        <p className="fine-print">
          {t('读取时间')} <time dateTime={observation.observedAt}>{observation.observedAt}</time> ·
          IBKR /iserver/accounts
        </p>
      )}
      <p className="fine-print">{t('仅反映本次核验。监控仍只拟单，提交须逐笔人工确认。')}</p>
    </div>
  );
}
interface Props {
  client: ApiClient;
  id: string;
  revision: number;
  scopes: string[];
  accountId: string;
  selectedAccountId: string;
  selectionRevision: number;
}
export function MonitorPaperSession({
  client,
  id,
  revision,
  accountId,
  scopes,
  selectedAccountId,
  selectionRevision,
}: Props): ReactNode {
  const t = useI18n();
  const [result, setResult] = useState<MonitorSessionReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  const key = JSON.stringify([
    id,
    revision,
    accountId,
    selectedAccountId,
    selectionRevision,
    scopes,
  ]);
  const same = accountId === selectedAccountId && selectionRevision > 0;
  const permitted = ['broker', 'portfolio', 'trade'].every((scope) => scopes.includes(scope));
  useEffect(() => {
    function clear(): void {
      request.current?.abort();
      request.current = null;
      setError(null);
      setBusy(false);
      setResult(null);
    }
    clear();
    const release = onBrokerReadChange(clear);
    document.addEventListener('visibilitychange', clear);
    window.addEventListener('pagehide', clear);
    return () => {
      request.current?.abort();
      release();
      document.removeEventListener('visibilitychange', clear);
      window.removeEventListener('pagehide', clear);
    };
  }, [key, client]);
  useEffect(() => {
    if (!result) return;
    const timeout = window.setTimeout(() => setResult(null), 60000);
    return () => window.clearTimeout(timeout);
  }, [result]);
  async function review(): Promise<void> {
    if (!same || !permitted || busy) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const input = MonitorSessionRequestSchema.parse({
        id,
        expectedRevision: revision,
        accountId,
        selectionRevision,
        allowedScopes: scopes,
        humanReviewed: true,
      });
      const report = await client.write(
        '/api/strategy-monitors/session',
        input,
        MonitorSessionReportSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (!matchesMonitorSession(input, report))
        throw new UiInputError('核验结果与监控账户或版本不符，请刷新。');
      setResult(report);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section aria-label={t('模拟会话核验')}>
      <p>
        {t('拟单账户')} <strong>{accountId}</strong> · {t('本地运行，未授权提交')}
      </p>
      {!same ? (
        <p>{t('请先选中该监控账户再核验。')}</p>
      ) : !permitted ? (
        <p>{t('核验需要开启组合、订单拟定和券商只读权限。')}</p>
      ) : (
        <>
          <p className="fine-print">
            {t('只读查询网关的账户列表和当前选择。不会切换账户，结果显示一分钟。')}
          </p>
          <button type="button" onClick={() => void review()} disabled={busy}>
            {busy ? t('正在核验模拟会话') : t('只读核验 PAPER 会话')}
          </button>
          <MonitorFailureNotice error={error} />
          {result ? (
            <MonitorObservationView report={result} />
          ) : (
            !busy && <p>{t('当前没有有效的网关核验记录。')}</p>
          )}
        </>
      )}
    </section>
  );
}
