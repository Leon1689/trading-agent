import { StockCostPanel } from './StockCostPanel.tsx';
import { BrokerCheckList } from '../../shared/BrokerChecks.tsx';
import { AccountActivityPanel, PolicyLabel } from './AccountActivity.tsx';
import { BrokerConnectionDiscovery } from '../../app/BrokerConnections.tsx';
import { PortfolioExposureWorkbench } from './PortfolioExposureWorkbench.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { StrategyAllocation } from './StrategyAllocation.tsx';
import { readDisplayPreference, writeDisplayPreference } from '../../shared/display-preferences.ts';
import { LocalPaperWorkspace } from './LocalPaperWorkspace.tsx';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { ApiClient } from '../../shared/api.ts';
import { AccountsSchema, localizedDisplay } from '../../shared/models.ts';
import type { z } from 'zod';
import { EmptyState, ErrorNotice } from '../../shared/ui.tsx';
import { PortfolioBrief } from './PortfolioBrief.tsx';
import { LedgerBindings } from './LedgerBindings.tsx';
import { RebalanceWorkbench } from './RebalanceWorkbench.tsx';
import { ConsolidatedHoldings } from './ConsolidatedHoldings.tsx';

/** An unavailable list cannot authorize a fresh read. Fixed history has its own account binding. */
export function accountReadAvailable(
  accounts: z.infer<typeof AccountsSchema> | null,
  accountId: string,
  snapshot: string,
): boolean {
  if (!accountId || !accounts) return false;
  if (snapshot)
    return accounts.snapshots.some(
      (row) => row.id === snapshot && (!row.accountId || row.accountId === accountId),
    );
  return !accounts.unavailable && accounts.accounts.some((row) => row.accountId === accountId);
}

function AccountPositions({
  client,
  accountId,
  selectionRevision,
  onAccount,
}: {
  client: ApiClient;
  accountId: string;
  selectionRevision: number;
  onAccount: (value: string) => void;
}): ReactNode {
  const t = useI18n();
  const [accounts, setAccounts] = useState<z.infer<typeof AccountsSchema> | null>(null);
  const [snapshot, setSnapshot] = useState('');
  const [permission, setPermission] = useState(false);
  const [simulation, setSimulation] = useState(false);
  const [bindings, setBindings] = useState(false);
  const [rebalance, setRebalance] = useState(false);
  const [exposure, setExposure] = useState(false);
  const [allocation, setAllocation] = useState(false);
  const [consolidated, setConsolidated] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [hidden, setHidden] = useState(() => readDisplayPreference('amountsHidden', false));
  const [privacySaved, setPrivacySaved] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    setLoading(true);
    void client
      .get('/api/accounts', AccountsSchema, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setAccounts(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, attempt]);
  const partial = accounts?.checks?.some((row) => row.outcome !== 'ALL_LISTED') === true;
  const absent = !!accountId && !!accounts && !accountReadAvailable(accounts, accountId, '');
  const available = !loading && accountReadAvailable(accounts, accountId, snapshot);
  const canRead = permission && available;
  function privacy(): void {
    const next = !hidden;
    setHidden(next);
    setPrivacySaved(writeDisplayPreference('amountsHidden', next));
  }
  async function refreshSnapshots(signal: AbortSignal): Promise<void> {
    try {
      const value = await client.get('/api/accounts', AccountsSchema, signal);
      if (signal.aborted) return;
      if (!accountReadAvailable(value, accountId, snapshot)) {
        setPermission(false);
        setSnapshot('');
      }
      setAccounts(value);
    } catch (failure) {
      if (signal.aborted) return;
      setPermission(false);
      setSnapshot('');
      setAccounts(null);
      setError(failure);
    }
  }
  return (
    <section className="feature-page">
      <header className="section-heading">
        <div>
          <span className="eyebrow">{t('账户与数据时点始终明确')}</span>
          <h2>{t('持仓简报')}</h2>
        </div>
        <button type="button" data-feature-target="privacy" aria-pressed={hidden} onClick={privacy}>
          {hidden ? t('显示金额') : t('隐藏金额')}
        </button>
      </header>
      <StockCostPanel
        client={client}
        accountId={accountId}
        selectionRevision={selectionRevision}
        hidden={hidden}
        snapshotId={snapshot}
        updated={accounts?.snapshots.length}
        onManage={() => {
          setBindings(true);
          window.requestAnimationFrame(() =>
            document.getElementById('stock-ledger')?.scrollIntoView({ block: 'start' }),
          );
        }}
      />
      {bindings && (
        <div id="stock-ledger">
          <LedgerBindings client={client} hidden={hidden} />
        </div>
      )}
      <BrokerConnectionDiscovery client={client} />
      {!privacySaved && (
        <p role="status">{t('浏览器未允许保存金额偏好；本次隐藏设置仍然有效。')}</p>
      )}
      {loading && <p role="status">{t('正在读取账户列表…')}</p>}
      <div className="panel" aria-busy={loading}>
        <div className="form-grid">
          <label>
            {t('账户')}
            <select
              data-feature-target="account"
              value={accountId}
              onChange={(event) => {
                onAccount(event.target.value);
                setSnapshot('');
                setPermission(false);
              }}
            >
              <option value="">{t('请选择账户')}</option>
              {absent && (
                <option value={accountId} disabled>
                  {accountId} · {t('未知')}
                </option>
              )}
              {accounts?.accounts.map((account) => (
                <option key={account.accountId} value={account.accountId}>
                  {account.accountId} · {localizedDisplay(account.accessMode ?? 'READ_ONLY', t)}{' '}
                  {t('· 环境')} {localizedDisplay(account.environment, t)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('数据快照')}
            <select
              value={snapshot}
              onChange={(event) => {
                setSnapshot(event.target.value);
                if (absent) setPermission(false);
              }}
            >
              <option value="">{t('明确刷新时读取新的只读快照')}</option>
              {accounts?.snapshots
                .filter((item) => !item.accountId || item.accountId === accountId)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {localizedDisplay(item.asOf ?? item.receivedAt, t)} · {item.id}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {accountId && (
          <p>
            {t('当前应用配置')} ·{' '}
            <PolicyLabel
              value={accounts?.accounts.find((row) => row.accountId === accountId)?.executionPolicy}
            />{' '}
            · {t('账户列表仅用于选择。环境与可交易范围以读取时的会话证据为准。')}
          </p>
        )}
        <label className="check">
          <input
            type="checkbox"
            disabled={!available}
            checked={canRead}
            onChange={(event) => setPermission(event.target.checked)}
          />
          {t('允许本次券商只读查询与私人持仓分析；不授予交易执行。')}
        </label>
      </div>
      <ErrorNotice error={error} />
      <button
        type="button"
        data-feature-target="consolidate"
        aria-expanded={consolidated}
        onClick={() => setConsolidated((value) => !value)}
      >
        {consolidated ? t('收起多账户汇总') : t('查看多账户固定快照汇总')}
      </button>
      {consolidated && (
        <ConsolidatedHoldings
          key={JSON.stringify([accountId, hidden, accounts?.snapshots])}
          client={client}
          snapshots={accounts?.snapshots ?? []}
          hidden={hidden}
        />
      )}
      {absent && (
        <p className="notice" role="status">
          {t('当前账户未出现在本次列表中。请重新核对账户或选择历史快照。')}
        </p>
      )}
      <BrokerCheckList checks={accounts?.checks} />
      {!!accounts?.sourceWarnings?.length && (
        <div className="notice account-source-warnings">
          <strong>{t('账户来源限制')}</strong>
          <ul>
            {accounts.sourceWarnings.map((item, index) => (
              <li key={index}>
                {(
                  {
                    source_timestamp: t('账户列表未提供来源时点'),
                    'ibkr:source_timestamp': t('IBKR账户列表未提供来源时点'),
                    'moomoo:source_timestamp': t('moomoo账户列表未提供来源时点'),
                    'webull:source_timestamp': t('Webull账户列表未提供来源时点'),
                    'ibkr:hierarchical_subaccounts_not_enumerated': t('IBKR未枚举层级子账户'),
                    hierarchical_subaccounts_not_enumerated: t('IBKR未枚举层级子账户'),
                    'moomoo:account_region_and_trading_permissions_not_independently_verified':
                      t('moomoo账户地区与交易权限尚未独立验证'),
                    'webull:webull_region_permissions_and_environment_not_independently_verified':
                      t('Webull账户地区、权限和环境尚未独立验证'),
                    'rockflow:account_list_unavailable': t(
                      'RockFlow未通过只读核对，仅显示其他可读取来源',
                    ),
                    rockflow_paper_reported_grant_and_region_unverified: t(
                      'RockFlow返回模拟账户标识，地区与权限待核对',
                    ),
                    'rockflow:rockflow_paper_reported_grant_and_region_unverified': t(
                      'RockFlow返回模拟账户标识，地区与权限待核对',
                    ),
                    'rockflow:source_timestamp': t('RockFlow账户列表未提供来源时点'),
                    webull_region_permissions_and_environment_not_independently_verified:
                      t('Webull账户地区、权限和环境尚未独立验证'),
                    'webull:account_list_unavailable': t(
                      'Webull账户列表读取失败；当前仅显示其他可读取来源',
                    ),
                    account_region_and_trading_permissions_not_independently_verified:
                      t('账户地区与交易权限尚未独立验证'),
                    'ibkr:account_list_unavailable': t(
                      'IBKR账户列表读取失败；当前仅显示其他可读取来源',
                    ),
                    'moomoo:account_list_unavailable': t(
                      'moomoo账户列表读取失败；当前仅显示其他可读取来源',
                    ),
                  } as Record<string, string>
                )[item] ?? item}
              </li>
            ))}
          </ul>
        </div>
      )}
      {accounts?.unavailable && (
        <div className="notice" role="status">
          <strong>{t('账户连接尚未就绪')}</strong>
          <p>
            {accounts.unavailable.code === 'BROKER_SOURCES_UNAVAILABLE'
              ? t('未能读取任何券商账户列表。请逐家核对上方结果。')
              : accounts.unavailable.message}
          </p>
          <small>{accounts.unavailable.code}</small>
        </div>
      )}
      {!loading &&
        (error != null || accounts?.unavailable || !accounts?.accounts.length || partial) && (
          <div className="account-retry">
            <p role="status">
              {accounts?.unavailable || error != null
                ? t('请检查设置中的券商只读连接和账户范围，再重新读取列表。')
                : partial && accounts?.accounts.length
                  ? t('部分账户未能核对。重新读取会清除本页授权和快照选择。')
                  : t('当前没有可选账户。请在设置中检查券商只读连接与账户范围。')}
            </p>
            <button
              type="button"
              onClick={() => {
                setPermission(false);
                setSnapshot('');
                setAccounts(null);
                setAttempt((value) => value + 1);
              }}
            >
              {t('重新读取账户列表')}
            </button>
          </div>
        )}
      {(!canRead || !accountId) && (
        <EmptyState title={t('先选择账户与数据快照')}>
          {t(
            '账户列表会查询已授权的只读账户。持仓快照需要另行选择和授权，未连接时不显示示例资产。',
          )}
        </EmptyState>
      )}
      {canRead &&
        accountId &&
        (hidden ? (
          <p>{t('显示金额后可重新读取资金与成交。')}</p>
        ) : (
          <AccountActivityPanel
            key={JSON.stringify([selectionRevision, accountId, snapshot])}
            client={client}
            accountId={accountId}
            selectionRevision={selectionRevision}
            snapshot={snapshot}
            refresh={refreshSnapshots}
          />
        ))}
      {canRead && accountId && (
        <PortfolioBrief
          key={snapshot}
          client={client}
          accountId={accountId}
          snapshot={snapshot}
          hidden={hidden}
          onSnapshotRead={refreshSnapshots}
        />
      )}
      <button
        type="button"
        data-feature-target="exposure"
        aria-expanded={exposure}
        onClick={() => setExposure((value) => !value)}
      >
        {exposure ? t('收起重复敞口研究') : t('核对重复底层敞口与汇率')}
      </button>
      {exposure &&
        (hidden ? (
          <p>{t('金额已隐藏；恢复显示后可重新填写来源材料。')}</p>
        ) : (
          <PortfolioExposureWorkbench key={snapshot} client={client} />
        ))}
      <button
        type="button"
        aria-expanded={rebalance}
        onClick={() => setRebalance((value) => !value)}
      >
        {rebalance ? t('收起再平衡研究') : t('研究目标权重与再平衡')}
      </button>
      <button
        type="button"
        data-feature-target="allocation"
        aria-expanded={allocation}
        onClick={() => setAllocation((value) => !value)}
      >
        {allocation ? t('收起策略资金计划') : t('管理跨策略资金与暂停线')}
      </button>
      {allocation &&
        (hidden ? (
          <p>{t('金额已隐藏，请显示金额后再管理资金计划。')}</p>
        ) : (
          <StrategyAllocation
            client={client}
            selection={{ accountId, selectionRevision, snapshotId: snapshot, permission: canRead }}
          />
        ))}
      {rebalance &&
        (hidden ? (
          <p>{t('金额已隐藏。恢复显示后可重新填写再平衡情景。')}</p>
        ) : (
          <RebalanceWorkbench key={snapshot} client={client} />
        ))}
      <button type="button" aria-expanded={bindings} onClick={() => setBindings((value) => !value)}>
        {bindings ? t('收起账本账户归属') : t('人工核对 Wheel 账本账户归属')}
      </button>

      <button
        type="button"
        data-feature-target="simulation"
        aria-expanded={simulation}
        onClick={() => setSimulation((value) => !value)}
      >
        {simulation ? t('收起本地模拟') : t('打开本地模拟交易')}
      </button>
      {simulation &&
        (hidden ? (
          <p>{t('金额已隐藏；恢复显示后可重新打开本地模拟详情。')}</p>
        ) : (
          <LocalPaperWorkspace client={client} hidden={false} />
        ))}
    </section>
  );
}

// A changed account synchronously removes old permission and pending UI state.
export function PositionsFeature(props: {
  client: ApiClient;
  accountId: string;
  selectionRevision: number;
  onAccount: (value: string) => void;
}): ReactNode {
  return (
    <AccountPositions key={JSON.stringify([props.accountId, props.selectionRevision])} {...props} />
  );
}
