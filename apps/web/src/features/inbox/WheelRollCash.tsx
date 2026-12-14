import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { WheelRollCashReportSchema } from '../../../../../packages/contracts/src/wheel-roll-cash.ts';
import type { WheelRollCashReport } from '../../../../../packages/contracts/src/wheel-roll-cash.ts';
import type { WheelRollView } from '../../../../../packages/contracts/src/wheel-roll.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { Translate } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { WheelRollErrorNotice } from './WheelRollErrorNotice.tsx';

function money(value: string | null, t: Translate): string {
  if (value === null) return t('未知');
  const n = BigInt(value);
  const a = n < 0n ? -n : n;
  return `${n < 0n ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')} USD`;
}
const issues: Readonly<Record<string, MessageKey>> = {
  EXECUTION_HISTORY_UNRESOLVED: '已登记历史存在未解决差异，本腿合计暂不显示',
  ORDER_OBSERVATION_INCOMPLETE: '订单数量观测不完整',
  EXECUTIONS_UNAVAILABLE: '快照没有成交数据',
  UNATTRIBUTED_CONTRACT_EXECUTION: '同合约成交无法归属到本订单',
  EXECUTION_ID_MISSING: '缺少原始成交标识',
  EXECUTION_ID_CONFLICT: '同一成交标识存在不同内容',
  EXECUTION_IDENTITY_MISMATCH: '成交的账户、合约、方向或币种不匹配',
  EXECUTION_VALUE_UNKNOWN: '数量、单价、费用或乘数缺失或无效',
  EXECUTION_TIME_UNKNOWN: '成交时间缺少有效时区',
  SUBCENT_CASH: '现金含亚分金额，未自行舍入',
  QUANTITY_OVERFLOW: '成交数量超出精确范围',
  FILLED_QUANTITY_MISMATCH: '逐笔数量与订单已成交量不一致',
  NO_CONFIRMED_EXECUTION_COSTS: '没有可核对费用的成交，未按零费用处理',
};
const historyReasons: Readonly<Record<string, MessageKey>> = {
  NO_REGISTERED_HISTORY: '本来源尚未登记该成交；仅核对当前快照',
  MATCHING_REGISTERED_FACTS: '与已登记的单一版本一致',
  CURRENT_HUMAN_SELECTION: '与当前有效的人工选择一致',
  AMBIGUOUS_NAMESPACE: '同源存在多个登记范围，不能自行选择',
  MISSING_FROM_SNAPSHOT: '已登记本腿成交不在当前快照中',
  UNREGISTERED_VARIANT: '当前内容与已登记版本不同，请先登记并核对',
  CONFLICT_WITHOUT_CURRENT_SELECTION: '存在冲突，人工选择缺失、已撤销或已过期',
  DIFFERENT_SELECTED_VARIANT: '当前快照不同于人工选定版本，请核对正确快照',
};
function History({ history }: { history: WheelRollCashReport['close']['history'] }): ReactNode {
  const t = useI18n();
  if (!history) return null;
  return (
    <details className="wheel-roll-history" open>
      <summary>{t('同源跨快照核对')}</summary>
      <p>
        {t(
          '核对于 {at}；仅覆盖本账户、相同来源及模式的已登记成交。未登记不代表历史一致，人工选择不代表券商确认。',
          { at: history.checkedAt },
        )}
      </p>
      <ul>
        {history.items.map((item) => (
          <li key={item.executionId}>
            <strong>{item.executionId}</strong> ·{' '}
            {historyReasons[item.reason] ? t(historyReasons[item.reason]!) : item.reason}
            {item.observations.map((observation) => (
              <p className="fine-print" key={observation.key}>
                {t(
                  '登记 {key} · v{revision} · {namespace} · {variants} 个版本 · 裁决版本 {resolution}',
                  {
                    key: observation.key,
                    revision: observation.revision,
                    namespace: observation.namespace,
                    variants: observation.variants,
                    resolution: observation.resolutionRevision ?? t('无'),
                  },
                )}
              </p>
            ))}
          </li>
        ))}
      </ul>
      <p>{t('仅显示选定快照原行，未用其他快照替换或自动裁决。新登记或裁决变更后须重新核对。')}</p>
    </details>
  );
}
export function WheelRollCashResult({ report }: { report: WheelRollCashReport }): ReactNode {
  const t = useI18n();
  return (
    <section aria-label={t('固定成交现金核对')}>
      <p>
        {t('本次快照已记录成交：总费用 {fees}，净现金流 {net}（负值为净支出）。', {
          fees: money(report.observedFeesCents, t),
          net: money(report.observedNetCashCents, t),
        })}
      </p>
      <p>
        {t(
          '仅按本人声明的来源口径计算；未证明最终费用、结算余额或完整历史，未更新账本或释放预留。',
        )}
      </p>
      <p>
        {t('来源 {source} · {mode} · {authority}；来源时点 {asOf}，收到 {receivedAt}。', {
          source: report.snapshot.source,
          mode: t(report.snapshot.mode === 'synthetic' ? '合成数据' : '来源在线数据'),
          authority: report.snapshot.inputAuthority,
          asOf: report.snapshot.asOf ?? t('未知'),
          receivedAt: report.snapshot.receivedAt,
        })}
      </p>
      {(['close', 'open'] as const).map((role) => {
        const leg = report[role];
        return (
          <details key={role} open>
            <summary>
              {t(role === 'close' ? '旧腿买回' : '新腿卖出')} ·{' '}
              {t(leg.status === 'MATCHED_OBSERVED_FILLS' ? '与已观测成交量匹配' : '尚未核实')}
            </summary>
            <p>
              {t(
                '逐笔数量 {matched} / 订单已成交 {observed}；毛额 {gross}，费用 {fees}，净现金流 {net}。',
                {
                  matched: leg.matchedQuantity,
                  observed: leg.observedQuantity ?? t('未知'),
                  gross: money(leg.grossCents, t),
                  fees: money(leg.feesCents, t),
                  net: money(leg.netCashCents, t),
                },
              )}
            </p>
            {leg.issues.length > 0 && (
              <ul>
                {leg.issues.map((issue) => (
                  <li key={issue}>{issues[issue] ? t(issues[issue]!) : issue}</li>
                ))}
              </ul>
            )}
            <History history={leg.history} />
            <div
              className="wheel-roll-table"
              role="region"
              tabIndex={0}
              aria-label={t(role === 'close' ? '旧腿逐笔现金' : '新腿逐笔现金')}
            >
              <table>
                <thead>
                  <tr>
                    <th>{t('成交 / 来源行')}</th>
                    <th>{t('时间')}</th>
                    <th>{t('数量 / 单价')}</th>
                    <th>{t('费用')}</th>
                    <th>{t('净现金流')}</th>
                    <th>{t('来源净额原值')}</th>
                  </tr>
                </thead>
                <tbody>
                  {leg.rows.map((row) => (
                    <tr key={row.executionId}>
                      <td>
                        {row.executionId}
                        <br />
                        {row.rowIndexes.map((i) => i + 1).join(', ')}
                      </td>
                      <td>{row.asOf}</td>
                      <td>
                        {row.quantity} / {row.price}
                      </td>
                      <td>{money(row.feesCents, t)}</td>
                      <td>{money(row.netCashCents, t)}</td>
                      <td>{row.sourceNetAmount ?? t('未知')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
      <p className="fine-print">
        {t(
          '单价按每单位标的，费用按每笔成交的 USD 总额；来源净额原值口径未核实，不用于合计。快照 {id} · v{revision}，成交投影指纹 {hash}。',
          {
            id: report.snapshot.id,
            revision: report.snapshot.revision,
            hash: report.snapshot.hash,
          },
        )}
      </p>
    </section>
  );
}
export function WheelRollCash({
  client,
  view,
}: {
  client: ApiClient;
  view: WheelRollView;
}): ReactNode {
  const t = useI18n();
  const [snapshotId, setSnapshotId] = useState('');
  const [revision, setRevision] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [report, setReport] = useState<WheelRollCashReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function clear(): void {
    request.current?.abort();
    setReport(null);
    setError(null);
    setBusy(false);
    setConfirmed(false);
  }
  async function run(): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setReport(null);
    setError(null);
    setBusy(true);
    try {
      const value = await client.write(
        `/api/human/wheel-rolls/${encodeURIComponent(view.record.id)}/execution-cash`,
        {
          accountId: view.record.accountId,
          revision: view.record.revision,
          observationHash: view.observationHash,
          snapshotId,
          snapshotRevision: Number(revision),
          priceUnit: 'PER_UNDERLYING_UNIT',
          commissionUnit: 'PER_EXECUTION_TOTAL',
          commissionCurrency: 'USD',
          semanticsConfirmed: confirmed,
        },
        WheelRollCashReportSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setReport(value);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <details className="wheel-roll-cash">
      <summary>{t('核对逐笔成交与费用')}</summary>
      <p>
        {t(
          '先在持仓简报保存同账户固定快照，并刷新两腿订单；填写快照标识和版本。这里只读取本地记录。',
        )}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (confirmed) void run();
        }}
      >
        <label>
          {t('固定快照标识')}
          <input
            required
            maxLength={160}
            value={snapshotId}
            onChange={(e) => {
              clear();
              setSnapshotId(e.target.value);
            }}
          />
        </label>
        <label>
          {t('固定快照版本')}
          <input
            required
            inputMode="numeric"
            pattern="[1-9][0-9]{0,8}"
            value={revision}
            onChange={(e) => {
              clear();
              setRevision(e.target.value);
            }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => {
              request.current?.abort();
              setReport(null);
              setBusy(false);
              setConfirmed(e.target.checked);
            }}
          />
          {t(
            '我已核实来源单价按每单位标的报价，commission 是每笔成交的 USD 总费用（不是每股费用或累计费用）。',
          )}
        </label>
        <button type="submit" disabled={busy || !confirmed || !view.identityValid}>
          {t('计算已记录成交的现金流')}
        </button>
      </form>
      <WheelRollErrorNotice error={error} />
      {report && <WheelRollCashResult report={report} />}
    </details>
  );
}
