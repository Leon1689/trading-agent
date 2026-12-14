import { DailyAttributionView, DailyExplanation } from './DailyAttributionView.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { HoldingsReportSchema } from '../../../../../packages/contracts/src/holdings-report.ts';
import type { ApiClient } from '../../shared/api.ts';
import { localizedDisplay, document, documents } from '../../shared/models.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { ResearchResult } from '../chat/research/ResearchResult.tsx';
import { HoldingsContributionView, HoldingsContributionImport } from './HoldingsContribution.tsx';

type Report = z.infer<typeof HoldingsReportSchema>;
export function HoldingsReportCard({ report }: { report: Report }): ReactNode {
  const t = useI18n();
  const holdings = document(report.holdings);
  const delivery = document(report.delivery);
  const schedule = document(delivery.schedule);
  const securities = documents(document(report.research).results).map((row) => ({
    symbol: row.symbol,
    ...document(row.sections),
  }));
  return (
    <article className="panel" aria-label={t('固定快照持仓简报')}>
      <h4>{t('持仓研究简报')}</h4>
      <p>
        {t('账户')} {localizedDisplay(report.accountId ?? holdings.accountId, t)} {t('· 快照')}{' '}
        {localizedDisplay(report.snapshotId ?? holdings.snapshotId, t)}
      </p>
      <p>
        {t('来源')} {localizedDisplay(holdings.source, t)} · {localizedDisplay(holdings.mode, t)}{' '}
        {t('· 数据时点')} {localizedDisplay(holdings.asOf, t)} {t('· 获取')}{' '}
        {localizedDisplay(holdings.receivedAt, t)}
      </p>
      <p>
        {t('生成')} {localizedDisplay(report.generatedAt, t)} ·{' '}
        {delivery.trigger === 'MANUAL'
          ? t('人工生成')
          : delivery.trigger === 'SCHEDULED'
            ? t('定时生成')
            : t('历史记录，触发方式未记录')}
      </p>
      {delivery.schedule != null && (
        <p>
          {t('每天')} {localizedDisplay(schedule.localTime, t)} /{' '}
          {localizedDisplay(schedule.timeZone, t)} {t('· 对应计划时点')}{' '}
          {localizedDisplay(delivery.scheduledFor, t)}
        </p>
      )}
      <h5>{t('收益贡献')}</h5>
      {report.importedContribution ? (
        <>
          {report.importedDailyContribution && (
            <DailyAttributionView
              day={report.importedDailyContribution}
              research={report.research}
            />
          )}
          <HoldingsContributionView report={report} />
        </>
      ) : report.dailyContribution?.status === 'RECONCILED' ? (
        <DailyAttributionView day={report.dailyContribution} research={report.research} />
      ) : (
        <DailyExplanation value={report.dailyContribution ?? {}} />
      )}
      <p>{t('以下为该快照报告的资产值，不是日收益或券商净清算值；不同币种不直接相加。')}</p>
      {documents(holdings.currencies).map((row, index) => (
        <p key={index}>
          {localizedDisplay(row.currency, t)} {t('· 报告现金')}{' '}
          {localizedDisplay(row.reportedCash, t)} {t('· 持仓净市值')}{' '}
          {localizedDisplay(row.netPositionValue, t)}
        </p>
      ))}
      <p>
        {t('缺项：')}
        {Array.isArray(holdings.missing)
          ? holdings.missing.map((value) => localizedDisplay(value, t)).join('、') || t('未报告')
          : t('未知')}
      </p>
      <h5>{t('相关行情与事件')}</h5>
      {!securities.length && <p>{t('没有可显示的研究记录；不能据此判断没有市场事件。')}</p>}
      <ResearchResult data={{ securities }} />
      {Array.isArray(report.omittedSymbols) && report.omittedSymbols.length > 0 && (
        <p>
          {t('本次未研究标的：')}
          {report.omittedSymbols.map((value) => localizedDisplay(value, t)).join('、')}
        </p>
      )}
      <h5>{t('下一步待办')}</h5>
      <ul>
        {(Array.isArray(report.nextActions)
          ? report.nextActions
          : [t('核对快照和原始来源；交易须另建草稿并由本人确认。')]
        ).map((action, index) => (
          <li key={index}>{localizedDisplay(action, t)}</li>
        ))}
      </ul>
      <p>{t('此简报没有确认或提交订单。')}</p>
    </article>
  );
}
/** Mount with a report/account key so changed context cannot retain private content. */
export function HoldingsReportReader({
  client,
  accountId,
  reportId,
}: {
  client: ApiClient;
  accountId: string;
  reportId: string;
}): ReactNode {
  const t = useI18n();
  const [allowed, setAllowed] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  function revoke(): void {
    pending.current?.abort();
    pending.current = null;
    setReport(null);
    setError(null);
    setBusy(false);
  }
  async function read(targetId = reportId): Promise<void> {
    if (pending.current || !allowed) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setReport(null);
    setError(null);
    try {
      const value = await client.write(
        `/api/positions/reports/${encodeURIComponent(targetId)}/read`,
        { accountId, allowedScopes: ['broker', 'portfolio', 'market'] },
        HoldingsReportSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setReport(value);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (pending.current === controller) pending.current = null;
    }
  }
  return (
    <section>
      <label className="check">
        <input
          type="checkbox"
          checked={allowed}
          onChange={(event) => {
            revoke();
            setAllowed(event.target.checked);
          }}
        />
        {t('允许本次读取该账户简报（券商、持仓、市场资料），不授权交易')}
      </label>
      <button
        type="button"
        disabled={!allowed || busy}
        onClick={() => {
          void read();
        }}
      >
        {t('读取最近简报')}
      </button>
      <ErrorNotice error={error} />
      {allowed && report && <HoldingsReportCard report={report} />}
      {allowed && report && !report.importedContribution && (
        <HoldingsContributionImport
          key={report.id + ':' + report.revision}
          client={client}
          report={report}
          onImported={setReport}
        />
      )}
      {allowed &&
        report?.contributionVersions?.map((version) => (
          <button
            key={version.id}
            type="button"
            disabled={busy}
            onClick={() => {
              void read(version.id);
            }}
          >
            {t('读取收益材料版本 ·')} {version.sourceId} · {version.importedAt}
          </button>
        ))}
      {allowed && report?.importedContribution && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void read();
          }}
        >
          {t('返回原始简报与收益材料版本')}
        </button>
      )}
    </section>
  );
}
