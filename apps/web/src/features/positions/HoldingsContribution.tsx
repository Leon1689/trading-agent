import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { HoldingsReportSchema } from '../../../../../packages/contracts/src/holdings-report.ts';
import { holdingsContributionInput } from './holdings-contribution-input.ts';
import type { Translate } from '../../shared/i18n.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';

type Report = z.infer<typeof HoldingsReportSchema>;
export function contributionMoney(value: string | null, t: Translate): string {
  if (value === null) return t('未知');
  const cents = BigInt(value);
  const absolute = cents < 0n ? -cents : cents;
  return `${cents < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}
export function HoldingsContributionView({ report }: { report: Report }): ReactNode {
  const t = useI18n();
  const item = report.importedContribution;
  if (!item) return null;
  return (
    <section aria-label={t('本人导入的收益贡献材料')}>
      <p className="notice">
        {t(
          '本人导入材料，尚未经券商独立核实。金额为含收入与费用的期间净损益；不再重复扣费，不是价格涨幅、账户收益率或个人Wheel成本。',
        )}
      </p>
      <p>
        {t('来源')} {item.evidence.sourceId} · {item.evidence.sourceDescription}
      </p>
      <p>
        {t('收益期间')} {item.evidence.periodStartAt} {t('至')} {item.evidence.periodEndAt}{' '}
        {t('· 材料声明时区')} {item.evidence.timeZone}
        {t('（所列时间保留原始偏移）')}
      </p>
      <p>
        {t('来源观察')} {item.evidence.sourceObservedAt} {t('· 导入')} {item.importedAt}
      </p>
      <details>
        <summary>{t('固定来源与内容指纹')}</summary>
        <p>
          {t('原简报')} {item.sourceReportId} {t('/ 版本')} {item.sourceReportRevision}{' '}
          {t('· 快照版本')} {item.snapshotRevision}
        </p>
        <p>{item.evidenceSha256}</p>
      </details>
      <div
        className="table-scroll contribution-table"
        role="region"
        aria-label={t('逐合约收益贡献，可横向滚动')}
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th>{t('合约 / 标的')}</th>
              <th>{t('材料状态')}</th>
              <th>{t('币种')}</th>
              <th>{t('期间净损益')}</th>
            </tr>
          </thead>
          <tbody>
            {item.evidence.rows.map((row) => (
              <tr key={row.instrumentId}>
                <td>
                  {row.instrumentId} / {row.symbol}
                </td>
                <td>
                  {row.positionStatus === 'HELD_AT_SNAPSHOT'
                    ? t('快照仍持有')
                    : t('材料称期间内已平仓，未独立核实')}
                </td>
                <td>{row.currency}</td>
                <td>{contributionMoney(row.netPnlCents, t)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!report.importedDailyContribution &&
        report.contributionSummary?.map((row) => (
          <section key={row.currency}>
            <h6>
              {row.currency} {t('· 仅同币种核对')}
            </h6>
            <p>
              {t('已知合约合计')} {contributionMoney(row.knownPositionPnlCents, t)}{' '}
              {t('· 材料账户净损益')} {contributionMoney(row.reportedTotalPnlCents, t)}{' '}
              {t('· 尚未分配差额')} {contributionMoney(row.unallocatedPnlCents, t)}
            </p>
            <p>
              {t('未知金额 {count} 项；材料未包含的快照合约：', { count: row.unknownRows })}
              {row.missingPositionIds.join('、') || t('无')}。
            </p>
            <p>
              {row.arithmeticMatched
                ? t('材料内算术匹配，仍不代表来源完整或券商核对通过。')
                : t(
                    '归因不完整。差额可能包含未列明持仓、现金收入、费用、汇兑或其他项目；不猜测具体原因。',
                  )}
            </p>
          </section>
        ))}
      <p>{t('不跨币种相加；未知金额不会当成零损益。原始简报、快照和账本均保留。')}</p>
    </section>
  );
}
export function HoldingsContributionImport({
  report,
  client,
  onImported,
}: {
  report: Report;
  client: ApiClient;
  onImported: (report: Report) => void;
}): ReactNode {
  const t = useI18n();
  const [source, setSource] = useState('');
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function submit(): Promise<void> {
    if (!allowed || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    try {
      const evidence = holdingsContributionInput(source);
      const next = await client.write(
        `/api/positions/reports/${encodeURIComponent(report.id)}/contributions`,
        {
          accountId: report.accountId,
          revision: report.revision,
          allowedScopes: ['broker', 'portfolio', 'market', 'files'],
          evidence,
        },
        HoldingsReportSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) onImported(next);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (pending.current === controller) pending.current = null;
    }
  }
  const example = {
    schemaVersion: 1,
    accountId: report.accountId,
    snapshotId: report.snapshotId,
    sourceId: t('填写来源文件或记录ID'),
    sourceDescription: t('填写来源说明'),
    sourceObservedAt: t('填写ISO时间'),
    periodStartAt: t('填写期间起点ISO时间'),
    periodEndAt: t('填写期间终点ISO时间'),
    timeZone: t('填写IANA时区'),
    basis: 'NET_PERIOD_PNL_INCLUDING_INCOME_AND_FEES',
    rows: [
      {
        instrumentId: t('填写快照合约ID'),
        symbol: t('填写代码'),
        currency: t('填写三位币种'),
        positionStatus: 'HELD_AT_SNAPSHOT',
        netPnlCents: null,
      },
    ],
    totals: [{ currency: t('填写三位币种'), totalNetPnlCents: null }],
  };
  return (
    <details className="contribution-import">
      <summary>{t('为固定简报补充收益贡献材料')}</summary>
      <p>
        {t(
          '粘贴已核对的JSON材料，明确来源、最多31天的收益期间、合约及币种。跨周末或休市时仍保留真实区间，多日损益不能当作单日收益。期间须在快照之前24小时内结束。金额用整数分字符串（例如 "123" 是1.23），未知填null；每个净损益已包含收入和费用。已平仓合约须标记CLOSED_DURING_PERIOD，不会据此修改持仓。',
        )}
      </p>
      <details>
        <summary>{t('查看格式与当前账户/快照')}</summary>
        <pre>{JSON.stringify(example, null, 2)}</pre>
      </details>
      <details>
        <summary>{t('可选的单日明细格式')}</summary>
        <p>
          {t(
            '可将 dailyDetails 加到上述材料。须覆盖完整账户，起止为同一时区相邻两天的相同时刻，终点与快照一致。按实际成交填写数量，买入为正，卖出为负。费用填非负分值，入金与出金分别记正、负。缺少证据时请省略整段。',
          )}
        </p>
        <p>{t('合成示例，须替换为本人的完整材料')}</p>
        <pre>
          {JSON.stringify(
            {
              dailyDetails: {
                scope: 'FULL_ACCOUNT_CALENDAR_DAY',
                priceSource: t('填写来源说明'),
                activitySource: t('填写来源说明'),
                positions: [
                  {
                    instrumentId: t('填写快照合约ID'),
                    assetClass: 'STOCK',
                    multiplier: '1',
                    startQuantity: '10',
                    startPrice: '10',
                    endPrice: '11',
                    fills: [{ id: 'sample-1', at: t('填写ISO时间'), quantity: '2', price: '10.5' }],
                    incomeCents: '100',
                    feesCents: '50',
                  },
                ],
                cash: [
                  {
                    currency: 'USD',
                    openingCashCents: '5000',
                    externalFlowCents: '2400',
                    otherNetPnlCents: '0',
                  },
                ],
              },
            },
            null,
            2,
          )}
        </pre>
      </details>
      <label>
        {t('收益贡献材料 JSON')}
        <textarea
          aria-label={t('收益贡献材料 JSON')}
          maxLength={256000}
          rows={10}
          value={source}
          disabled={busy}
          onChange={(event) => {
            setSource(event.target.value);
            setAllowed(false);
            setError(null);
          }}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={allowed}
          onChange={(event) => {
            pending.current?.abort();
            pending.current = null;
            setBusy(false);
            setError(null);
            setAllowed(event.target.checked);
            if (!event.target.checked) setSource('');
          }}
        />
        {t('允许本次导入材料并读取对应账户、持仓和市场资料；不授权交易')}
      </label>
      <button
        type="button"
        disabled={!allowed || busy || !source.trim()}
        onClick={() => {
          void submit();
        }}
      >
        {t('保存为新的收益材料版本')}
      </button>
      <ErrorNotice error={error} />
      <p>
        {t(
          '原简报保持不变；相同内容重复导入返回同一版本。导入值仍标记为本人提供，来源文件ID不是券商验证。',
        )}
      </p>
    </details>
  );
}
