import { useState } from 'react';
import type { ReactNode } from 'react';
import type {
  WheelCollateralView,
  WheelCollateralBinding,
} from '../../../../packages/contracts/src/wheel-collateral.ts';
import { useI18n } from './i18n.tsx';
import type { MessageKey } from './messages.ts';
type Issue = Extract<WheelCollateralView, { status: 'REVIEW_REQUIRED' }>['reason'];
type Ready = Extract<WheelCollateralView, { status: 'READY' }>;
const reasons: Readonly<Record<Issue, MessageKey>> = {
  INCOMPLETE: '固定快照的持仓、挂单或时点不完整，请回持仓简报刷新并核实来源。',
  IDENTITY: '账户或资源编号冲突，须核对原始记录。',
  CASH: '请核实同币种已结算现金、扣款和全部其他预留。',
  DELIVERABLE: '请核实合约、乘数、到期日与标准实物交割。',
  ORDERS: '订单与成交数量无法核对，请刷新两处记录。',
  SHARES: '请核实股票数量、账户归属与全部股份预留。',
  TIME: '快照时点异常或早于已知成交，请重新获取。',
  PERMISSION: '当前没有此账户的只读权限，请核对连接。',
  SYNTHETIC: '合成快照不能用于外部券商确认。',
  MISSING: '此账户还没有固定快照，请先在持仓简报读取。',
};
export function CollateralIssue({ reason }: { reason: Issue }): ReactNode {
  const t = useI18n();
  return <span>{t(reasons[reason])}</span>;
}
export function CollateralVersion({ binding }: { binding: WheelCollateralBinding }): ReactNode {
  const t = useI18n();
  return (
    <p className="fine-print">
      {t('账户快照 · {id} · 版本 {revision}', { id: binding.id, revision: binding.revision })}
      <br />
      {binding.asOf} {binding.mode === 'synthetic' && <strong>{t('仅限合成验收')}</strong>}
    </p>
  );
}
function fillBlank(form: HTMLFormElement | null, view: Ready): number {
  if (!form) return 0;
  let count = 0;
  function set(name: string, value: string | null): void {
    const field = form?.elements.namedItem(name);
    if (
      value &&
      (field instanceof HTMLTextAreaElement ||
        (field instanceof HTMLInputElement && field.type === 'text')) &&
      !field.value.trim()
    ) {
      field.value = value;
      count++;
    }
  }
  set('wheelAsOf', view.binding.asOf);
  set('shares', view.shares);
  set(
    'obligations',
    view.obligations
      .map((row) =>
        [row.id, row.strategy, row.symbol, row.contracts, row.multiplier, row.strike].join(' '),
      )
      .join('\n'),
  );
  set(
    'reservations',
    view.reservations.map((row) => [row.id, row.symbol, row.shares].join(' ')).join('\n'),
  );
  const basis = form.elements.namedItem('basis');
  if (basis instanceof HTMLSelectElement) {
    if (basis.value === 'GROSS_SETTLED') set('cash', view.grossForPuts);
    if (basis.value === 'AVAILABLE') {
      set('cash', view.settledAvailable);
      if (view.reserves)
        set(
          'deductedReserves',
          view.reserves
            .map((row) => [row.obligationId, row.currency, row.amount].join(' '))
            .join('\n'),
        );
    }
  }
  for (const row of view.represented) set('wheelResource:' + row.orderId, row.resourceId);
  return count;
}
export function WheelCollateralPanel({ view }: { view: WheelCollateralView }): ReactNode {
  const t = useI18n();
  const [count, setCount] = useState<number | null>(null);
  if (view.status === 'REVIEW_REQUIRED')
    return (
      <p role="alert" className="notice">
        <CollateralIssue reason={view.reason} />
      </p>
    );
  return (
    <section className="sub-card wheel-fixed-source" aria-label={t('固定快照中的股份与现金')}>
      <h4>{t('固定快照中的股份与现金')}</h4>
      <CollateralVersion binding={view.binding} />
      <p className="fine-print">{view.source} · USD</p>
      {view.availableShares !== null && (
        <p>
          {t('本次候选前可用 {shares} 股，已有及挂单 Call 占用 {covered} 股。', {
            shares: view.availableShares,
            covered: view.coveredShares ?? t('未知'),
          })}
        </p>
      )}
      {view.grossForPuts !== null && (
        <>
          <p>
            {t('已结算 {gross}，其他预留 {other}，扣除其他预留后可供 Put 核对 {funds}。', {
              gross: view.settledCash ?? t('未知'),
              other: view.otherReserved ?? t('未知'),
              funds: view.grossForPuts,
            })}
          </p>
          <p>
            {t('本账户全部 Put 义务 {demand}，已扣预留后的可用现金 {available}。', {
              demand: view.putDemand ?? t('未知'),
              available: view.settledAvailable ?? t('未知'),
            })}
          </p>
        </>
      )}
      {view.obligations.map((row) => (
        <p key={row.id}>
          <strong>
            {row.id} · {row.symbol} {row.strategy} · {row.expiration}
          </strong>
          <br />
          {t('持有 {held} 张，挂单剩余 {working} 张，合计 {total} 张。', {
            held: row.held,
            working: row.working,
            total: row.contracts,
          })}
          {t(' · 乘数 {multiplier} · 行权价 {strike}', {
            multiplier: row.multiplier,
            strike: row.strike,
          })}
        </p>
      ))}
      {view.reservations.map((row) => (
        <p key={row.id}>
          {row.id} · {row.symbol} · {row.shares} {t('股')}
        </p>
      ))}
      {view.reserves?.map((row) => (
        <p key={row.obligationId}>
          {t('快照已扣 {id} · {amount} {currency}', {
            id: row.obligationId,
            amount: row.amount,
            currency: row.currency,
          })}
        </p>
      ))}
      <p className="fine-print">
        {t('只填入空白的来源数据。现金须先选择口径。请核对已有内容并补充尚未反映的预留。')}
      </p>
      <button
        type="button"
        onClick={(event) => setCount(fillBlank(event.currentTarget.form, view))}
      >
        {t('从快照填入空白字段')}
      </button>
      {count !== null && (
        <p role="status">{t('已填入 {count} 个空白字段。请逐项核对。', { count })}</p>
      )}
      <input type="hidden" name="wheelSnapshotBinding" value={JSON.stringify(view.binding)} />
      <label className="check">
        <input type="checkbox" name="wheelSnapshotReviewed" required />
        {t('我已核对此版本快照、时点及全部占用')}
      </label>
    </section>
  );
}
