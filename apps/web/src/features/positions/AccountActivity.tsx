import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AccountActivitySchema } from '../../../../../packages/contracts/src/account-activity.ts';
import type {
  AccountActivity,
  AccountPolicy,
} from '../../../../../packages/contracts/src/account-activity.ts';
import type { ApiClient } from '../../shared/api.ts';
import { UiInputError } from '../../shared/input-error.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';

export function PolicyLabel({ value }: { value: AccountPolicy | undefined }): ReactNode {
  const t = useI18n();
  return value === 'IBKR_PAPER_CONFIGURED'
    ? t('另有 IBKR PAPER 配置，执行时须独立复核并逐笔确认')
    : value === 'LOCAL_SIM_SEPARATE'
      ? t('另有本地模拟，资金与券商分开')
      : t('仅有只读入口');
}
type Category = 'cash' | 'positions' | 'orders' | 'executions';
function Records({
  title,
  section,
  activity,
  columns,
}: {
  title: string;
  section: Category;
  activity: AccountActivity;
  columns: [string, string][];
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const rows: Record<string, string | null>[] = activity[section];
  const first = page * 10;
  const end = Math.min(first + 10, rows.length);
  const state = activity.coverage[section];
  return (
    <section className="activity-rows" aria-label={title}>
      <h5>
        {title} · {rows.length}
      </h5>
      <p>
        {state === 'UNAVAILABLE'
          ? t('未取得该部分资料')
          : state === 'REPORTED_COMPLETE'
            ? t('来源声明已覆盖')
            : t('范围有限')}
      </p>
      {state !== 'UNAVAILABLE' && !rows.length && (
        <p>
          {state === 'REPORTED_COMPLETE'
            ? t('本次完整范围内无记录')
            : t('当前来源未返回记录，不能据此判断账户没有活动。')}
        </p>
      )}
      {rows.length > 10 && (
        <div className="actions">
          <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            {t('{title}上一页', { title })}
          </button>
          <span>
            {t('记录 {start}–{end}，共 {total} 条', { start: first + 1, end, total: rows.length })}
          </span>
          <button type="button" disabled={end >= rows.length} onClick={() => setPage((p) => p + 1)}>
            {t('{title}下一页', { title })}
          </button>
        </div>
      )}
      {rows.slice(first, end).map((row, index) => (
        <dl key={first + index} className="activity-line">
          {[...columns, ['asOf', t('资金或记录的来源时点')] as [string, string]].map(
            ([key, heading]) => (
              <div key={key}>
                <dt>{heading}</dt>
                <dd>{row[key] ?? t('未知')}</dd>
              </div>
            ),
          )}
        </dl>
      ))}
    </section>
  );
}
export function AccountActivityView({ activity: a }: { activity: AccountActivity }): ReactNode {
  const t = useI18n();
  const session = a.session;
  const warnings: Record<string, string> = {
    non_atomic_snapshot: t('各部分独立获取，无法证明账户在同一时点的总额。'),
    order_visibility_limited_to_current_brokerage_session: t('只显示当前券商会话内可见的委托。'),
    executions_limited_to_gateway_selected_account_and_current_plus_six_previous_days:
      t('成交受网关当前所选账户及近期查询窗口限制。'),
    fees_and_corporate_actions_not_reconstructed: t('没有重建费用和公司行动历史。'),
    unattributed_orders_excluded: t('已排除无法认定所属账户的委托。'),
    unattributed_executions_excluded: t('已排除无法认定所属账户的成交。'),
    ibkr_session_account_not_selected: t('网关没有选中这个账户，环境未知。'),
    ibkr_session_unverified: t('缺少可核对的会话环境证据。'),
    available_funds_unreported: t('没有可核对的可用资金及币种。'),
    source_valuation_timestamp: t('来源未报告估值时点。'),
    orders_and_fills_not_requested: t('本来源未查询委托和成交。'),
    funds_summary_uses_provider_fx_without_observation_time:
      t('汇总资金使用来源换算，汇率时点未知。'),
    settled_and_csp_available_cash_unknown: t('已结算现金与卖出看跌期权担保金均未知。'),
    position_market_value_not_reported: t('来源没有报告逐项持仓市值。'),
    position_id_is_not_verified_cross_broker_contract_identity: t('持仓编号仅在来源内有效。'),
    orders_fills_fees_and_corporate_actions_not_requested:
      t('本来源未查询委托、成交、费用和公司行动。'),
    csp_available_cash_and_fx_time_unknown: t('担保金及汇率时点均未知。'),
    account_environment_and_region_not_independently_verified: t('账户环境和地区没有独立证据。'),
    positions_truncated: t('仅返回部分持仓记录。'),
    orders_truncated:
      a.source === 'ibkr'
        ? t('委托列表达到返回上限，可能还有其他委托。')
        : t('仅返回部分委托记录。'),
    orders_not_confirmed_as_snapshot: t('券商尚未确认本次委托列表，空列表不能证明没有委托。'),
    'orders_unavailable:UPSTREAM_SCHEMA': t('委托数据不完整或相互矛盾，无法核实。'),
    'executions_unavailable:UPSTREAM_SCHEMA': t('成交数据不完整或相互矛盾，无法核实。'),
    positions_incomplete: t('持仓记录可能不完整，请核对券商明细。'),
    executions_truncated: t('仅返回部分成交记录。'),
    native_currency_cash_missing: t('缺少原币现金。'),
  };
  const common: [string, string][] = [
    ['symbol', t('代码')],
    ['instrumentId', t('合约 ID')],
    ['currency', t('币种')],
  ];
  return (
    <article className="panel account-activity" aria-label={t('所选账户的只读明细')}>
      <h4>
        {a.accountId} · {t('账户资金与成交')}
      </h4>
      <p>
        {t('来源')} {a.source ?? t('未知')} ·{' '}
        {a.mode === 'live'
          ? t('券商接口读取')
          : a.mode === 'synthetic'
            ? t('合成资料，仅供验证')
            : t('未知')}{' '}
        · {a.readKind === 'NEW_SNAPSHOT' ? t('本次采集') : t('固定快照回读')}
      </p>

      <p>
        {t('快照')} {a.snapshotId} · r{a.snapshotRevision}
      </p>
      <p>
        {t('数据时点')} {a.asOf ?? t('未知')} · {t('收到时间')} {a.receivedAt ?? t('未知')}
      </p>
      {!a.coverage.atomic && <p>{t('各部分来自不同请求，无法确认同一估值时点。')}</p>}
      <section aria-label={t('会话与权限')}>
        <h5>
          {t('快照记录的环境')} · {a.environment} · {a.accessMode}
        </h5>
        {session ? (
          <>
            <p>
              {session.listed ? t('券商会话列为可交易') : t('券商会话未列为可交易')} ·{' '}
              {session.selected ? t('当时已在券商端选中') : t('当时未在券商端选中')}
            </p>
            <p>
              {session.source} · {t('记录时间')} {session.observedAt}
            </p>
          </>
        ) : (
          <p>{t('无可核对的券商会话，交易资格未知。')}</p>
        )}
        <p>
          {t('当前应用配置')} · <PolicyLabel value={a.executionPolicy} />
        </p>
        <p className="notice">{t('本页只读取证据。LIVE 写入关闭，快照不授予执行权限。')}</p>
      </section>
      <h5>{t('只读资金摘要')}</h5>
      {(['AVAILABLE_FUNDS', 'BUYING_POWER'] as const).map((kind) => {
        const row = a.funds.find((item) => item.kind === kind);
        return (
          <p key={kind}>
            <strong>
              {kind === 'AVAILABLE_FUNDS' ? t('可用资金') : t('购买力')} · {row?.currency}{' '}
              {row?.value ?? t('未知')}
            </strong>
            {row && (
              <>
                {' '}
                · {row.field} · {t('数据时点')} {row.asOf ?? t('未知')}
              </>
            )}
          </p>
        );
      })}
      <p>
        {t('可用资金、购买力与现金采用来源各自的口径，不累加，也不据此确定可卖出期权的担保金。')}
      </p>
      <Records
        title={t('分币种现金')}
        section="cash"
        activity={a}
        columns={[
          ['currency', t('币种')],
          ['cash', t('现金')],
          ['settledCash', t('已结算现金')],
          ['availableCash', t('来源报告的可用现金')],
          ['buyingPower', t('购买力')],
        ]}
      />
      <Records
        title={t('持仓记录')}
        section="positions"
        activity={a}
        columns={[
          ...common,
          ['assetClass', t('合约类别')],
          ['quantity', t('数量')],
          ['marketPrice', t('市价')],
          ['marketValue', t('市值')],
        ]}
      />
      {a.source === 'ibkr' && (
        <p>
          {t(
            '委托只覆盖会话可见范围，成交只保留能核对归属的记录。空列表无法证明该账户没有委托或成交。',
          )}
        </p>
      )}
      <Records
        title={t('委托记录')}
        section="orders"
        activity={a}
        columns={[
          ['orderId', t('订单号')],
          ...common,
          ['side', t('方向')],
          ['orderType', t('委托类型')],
          ['status', t('状态')],
          ['quantity', t('委托总量')],
          ['filled', t('已成交量')],
          ['remaining', t('待成交量')],
          ['price', t('报告价格')],
        ]}
      />
      <Records
        title={t('成交记录')}
        section="executions"
        activity={a}
        columns={[
          ['executionId', t('成交号')],
          ['orderRef', t('关联订单')],
          ...common,
          ['side', t('方向')],
          ['quantity', t('数量')],
          ['price', t('报告价格')],
          ['commission', t('佣金')],
          ['netAmount', t('成交净额')],
        ]}
      />
      {a.warnings.length > 0 && (
        <details>
          <summary>
            {t('记录范围与缺项')} · {a.warnings.length}
          </summary>
          <ul>
            {a.warnings.map((value) => (
              <li key={value}>{Object.hasOwn(warnings, value) ? warnings[value] : value}</li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
export function AccountActivityPanel({
  client,
  accountId,
  selectionRevision,
  snapshot,
  refresh,
}: {
  client: ApiClient;
  accountId: string;
  selectionRevision: number;
  snapshot: string;
  refresh: (signal: AbortSignal) => Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [activity, setActivity] = useState<AccountActivity | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function load(): Promise<void> {
    if (request.current) return;
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    setActivity(null);
    setError(null);
    try {
      const value = await client.write(
        '/api/positions/activity',
        {
          accountId,
          selectionRevision,
          ...(snapshot ? { snapshotId: snapshot } : {}),
          allowedScopes: ['broker', 'portfolio'],
        },
        AccountActivitySchema,
        'POST',
        c.signal,
      );
      if (c.signal.aborted) return;
      if (
        value.accountId !== accountId ||
        value.selectionRevision !== selectionRevision ||
        (snapshot
          ? value.snapshotId !== snapshot || value.readKind !== 'FIXED_SNAPSHOT'
          : value.readKind !== 'NEW_SNAPSHOT')
      )
        throw new UiInputError('返回的快照与本次选择不符，已丢弃。');
      setActivity(value);
      if (!snapshot) await refresh(c.signal);
    } catch (e) {
      if (!c.signal.aborted) {
        setError(e);
        setActivity(null);
      }
    } finally {
      if (request.current === c) request.current = null;
      if (!c.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="activity-workbench" aria-label={t('账户资金与成交')}>
      <p>{t('读取资金与成交时会保留固定快照。页面不会切换券商会话或执行订单。')}</p>
      <div className="actions">
        <button type="button" disabled={busy || !selectionRevision} onClick={() => void load()}>
          {busy
            ? t('正在读取…')
            : snapshot
              ? t('查看固定快照的资金与成交')
              : t('读取新快照并查看资金与成交')}
        </button>
        {activity && (
          <button type="button" onClick={() => setActivity(null)}>
            {t('清除本页资金明细')}
          </button>
        )}
      </div>
      <ErrorNotice error={error} />
      {activity && <AccountActivityView key={activity.snapshotId} activity={activity} />}
    </section>
  );
}
