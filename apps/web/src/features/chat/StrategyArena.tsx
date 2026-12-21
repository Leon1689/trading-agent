import { StrategyPaperComparison } from './StrategyPaperComparison.tsx';
import { StrategyLocalCapture } from './StrategyLocalCapture.tsx';
import { StrategyHistory, StrategySettlementDetails, exactMinor } from './StrategyHistory.tsx';
import { StrategyFlowDetails } from './StrategyFlowDetails.tsx';
import type { Translate } from '../../shared/i18n.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { StrategyRecordImport } from './StrategyRecordImport.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArenaListResultSchema,
  ArenaDetailResultSchema,
  ArenaFollowResultSchema,
} from '../../../../../packages/contracts/src/strategy-arena.ts';
import type {
  ArenaList,
  ArenaDetail,
  ArenaRow,
} from '../../../../../packages/contracts/src/strategy-arena.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
interface Props {
  accountId?: string;
  selectionRevision?: number;
  client: ApiClient;
  scopes: readonly string[];
}
const kindLabel = { BACKTEST: '本地回测', SIMULATION: '仿真记录', ACTUAL: '实际记录' } as const;
const percent = (v: number): string =>
  new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 }).format(v);
const quantity = (v: number): string =>
  new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 8 }).format(v);
const missingKeys = [
  '所选区间估值边界不完整、存在非正区间起点或计算超限；现金流调整收益保持未知。',
  '所选区间缺少精确起止收盘估值，或起点净值不为正；不填补、不排序为零收益。',
  '现金流存在或尚未核对；展示原始估值、持仓和交易，不计算未经调整的收益与回撤。',
] as const;
export function missingCopy(value: string | null, t: Translate): string {
  const key = missingKeys.find((item) => item === value);
  return key ? t(key) : (value ?? t('未知'));
}
function daysBefore(date: string, days: number): string {
  return new Date(Date.parse(date + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
}
export function StrategyArena(props: Props): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section className="strategy-arena" aria-label={t('策略研究榜单')}>
      <button
        type="button"
        data-feature-target="arena"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? t('收起策略研究榜单') : t('打开策略研究榜单')}
      </button>
      {open &&
        (props.scopes.includes('portfolio') ? (
          <ArenaBrowser
            key={JSON.stringify([
              props.accountId,
              props.selectionRevision,
              [...props.scopes].sort(),
            ])}
            {...props}
          />
        ) : (
          <p className="notice">{t('请先允许“私人研究与策略”。尚未读取研究记录。')}</p>
        ))}
    </section>
  );
}
function ArenaBrowser({ client, scopes, accountId, selectionRevision }: Props): ReactNode {
  const t = useI18n();
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [from, setFrom] = useState(() => daysBefore(new Date().toISOString().slice(0, 10), 30));
  const [kind, setKind] = useState<'BACKTEST' | 'SIMULATION' | 'ACTUAL'>('BACKTEST');
  const [returnFilter, setReturnFilter] = useState<'ALL' | 'GAIN' | 'LOSS'>('ALL');
  const [filter, setFilter] = useState<'ALL' | 'FOLLOWED'>('ALL');
  const [sort, setSort] = useState<'RETURN' | 'NAME'>('RETURN');
  const [list, setList] = useState<ArenaList | null>(null);
  const [detail, setDetail] = useState<ArenaDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!detail) return;
    resultRef.current?.focus({ preventScroll: true });
    resultRef.current?.scrollIntoView({ block: 'start' });
  }, [detail]);
  useEffect(() => () => request.current?.abort(), []);
  function reset(): void {
    request.current?.abort();
    setPending(false);
    setList(null);
    setDetail(null);
    setError(null);
  }
  async function perform(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    try {
      await work(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  const readList = (
    offset: number,
    signal: AbortSignal,
    expectedSnapshot?: string,
  ): Promise<ArenaList> =>
    client.write(
      '/api/strategy-research/list',
      {
        allowedScopes: scopes,
        range: { from, to },
        kind,
        filter,
        returnFilter,
        sort,
        limit: 5,
        offset,
        ...(expectedSnapshot ? { expectedSnapshot } : {}),
      },
      ArenaListResultSchema,
      'POST',
      signal,
    );
  const readDetail = (
    row: Pick<ArenaRow, 'strategyId' | 'runId'>,
    range: { from: string; to: string } | null,
    signal: AbortSignal,
  ): Promise<ArenaDetail> =>
    client.write(
      '/api/strategy-research/detail',
      { allowedScopes: scopes, strategyId: row.strategyId, runId: row.runId, range },
      ArenaDetailResultSchema,
      'POST',
      signal,
    );
  function load(offset = 0): void {
    const snapshot = offset > 0 ? list?.snapshot : undefined;
    setList(null);
    setDetail(null);
    void perform(async (signal) => {
      const value = await readList(offset, signal, snapshot);
      if (!signal.aborted) setList(value);
    });
  }
  function view(
    row: Pick<ArenaRow, 'strategyId' | 'runId'>,
    range: { from: string; to: string } | null,
  ): void {
    setDetail(null);
    void perform(async (signal) => {
      const value = await readDetail(row, range, signal);
      if (!signal.aborted) setDetail(value);
    });
  }
  function follow(row: ArenaRow): void {
    const selected = detail;
    setDetail(null);
    setList(null);
    void perform(async (signal) => {
      await client.write(
        '/api/strategy-research/follow',
        {
          allowedScopes: scopes,
          strategyId: row.strategyId,
          revision: row.followRevision,
          followed: !row.followed,
        },
        ArenaFollowResultSchema,
        'POST',
        signal,
      );
      const listing = await readList(0, signal);
      const updated = selected
        ? await readDetail(
            selected.row,
            selected.row.performance?.basis === 'INITIAL_CAPITAL' ? null : selected.range,
            signal,
          )
        : null;
      if (!signal.aborted) {
        setList(listing);
        setDetail(updated);
      }
    });
  }
  const followButton = (row: ArenaRow): React.JSX.Element => (
    <button
      type="button"
      disabled={pending}
      aria-label={t(row.followed ? '取消关注：{name}' : '关注：{name}', { name: row.name })}
      onClick={() => follow(row)}
    >
      {row.followed ? t('取消关注') : t('关注策略')}
    </button>
  );
  return (
    <div className="panel arena-browser">
      <h3>{t('本机策略研究榜单')}</h3>
      <p>
        {t(
          '从所选分类的已保存记录中，每个策略选择最近保存的一次。统一日期比较；数据不足保留缺项。回测、仿真和实际记录分别查询，不混合排序。',
        )}
      </p>
      <p className="fine-print">
        {t(
          '关注只保存本机收藏，不分配资金、不启动监控、不创建订单。回测仅反映明确输入，不保证未来结果。',
        )}
      </p>
      <StrategyRecordImport
        client={client}
        scopes={scopes}
        onImported={(selected) => {
          reset();
          setKind(selected);
        }}
      />
      <label>
        {t('记录分类')}
        <select
          aria-label={t('策略记录分类')}
          value={kind}
          onChange={(event) => {
            reset();
            setKind(
              event.target.value === 'SIMULATION'
                ? 'SIMULATION'
                : event.target.value === 'ACTUAL'
                  ? 'ACTUAL'
                  : 'BACKTEST',
            );
          }}
        >
          <option value="BACKTEST">{t('本地回测')}</option>
          <option value="SIMULATION">{t('仿真记录')}</option>
          <option value="ACTUAL">{t('实际记录')}</option>
        </select>
      </label>
      {kind !== 'BACKTEST' && (
        <p className="notice">
          {t('本地模拟成交和本人导入的记录均绑定固定版本。请逐份核对来源，未自动验证券商数据。')}
          {kind === 'ACTUAL' && !scopes.includes('broker')
            ? t('请先允许券商数据范围；未授权记录不会显示。')
            : ''}
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          load();
        }}
      >
        <div className="form-grid">
          <label>
            {t('比较起日（UTC日期）')}
            <input
              aria-label={t('榜单起日')}
              type="date"
              required
              value={from}
              max={to}
              onChange={(e) => {
                reset();
                setFrom(e.target.value);
              }}
            />
          </label>
          <label>
            {t('比较止日（UTC日期）')}
            <input
              aria-label={t('榜单止日')}
              type="date"
              required
              value={to}
              min={from}
              onChange={(e) => {
                reset();
                setTo(e.target.value);
              }}
            />
          </label>
          <label>
            {t('范围')}
            <select
              aria-label={t('榜单范围')}
              value={filter}
              onChange={(e) => {
                reset();
                setFilter(e.target.value === 'FOLLOWED' ? 'FOLLOWED' : 'ALL');
              }}
            >
              <option value="ALL">{t('所有本机策略')}</option>
              <option value="FOLLOWED">{t('已关注')}</option>
            </select>
          </label>
          <label>
            {t('收益筛选')}
            <select
              aria-label={t('收益筛选')}
              value={returnFilter}
              onChange={(e) => {
                reset();
                setReturnFilter(
                  e.target.value === 'GAIN' ? 'GAIN' : e.target.value === 'LOSS' ? 'LOSS' : 'ALL',
                );
              }}
            >
              <option value="ALL">{t('全部收益及缺项')}</option>
              <option value="GAIN">{t('正收益')}</option>
              <option value="LOSS">{t('负收益')}</option>
            </select>
          </label>
          <label>
            {t('排序')}
            <select
              aria-label={t('榜单排序')}
              value={sort}
              onChange={(e) => {
                reset();
                setSort(e.target.value === 'NAME' ? 'NAME' : 'RETURN');
              }}
            >
              <option value="RETURN">{t('同区间收益从高到低')}</option>
              <option value="NAME">{t('策略名称')}</option>
            </select>
          </label>
        </div>
        <button type="submit" disabled={pending || !from || !to || from >= to}>
          {t('刷新研究榜单')}
        </button>
      </form>
      {pending && <p role="status">{t('正在读取或更新研究记录…')}</p>}
      <ErrorNotice error={error} />
      {list && (
        <>
          <p>
            {t('{kind} · {from} 至 {to} · 共 {count} 项策略', {
              kind: t(kindLabel[list.kind]),
              from: list.range.from,
              to: list.range.to,
              count: list.total,
            })}
          </p>
          {list.rows.length === 0 && (
            <p>
              {t(
                '没有符合条件的已授权记录。请保存策略及回测，或导入绑定策略版本的记录；系统不会填入演示收益。',
              )}
            </p>
          )}
          <ul className="arena-list">
            {list.rows.map((row) => (
              <li key={row.strategyId}>
                <h4>{row.name}</h4>
                <p>
                  {t('策略 v')}
                  {row.version} · {t(kindLabel[row.kind])} · {row.dataAuthority}
                </p>
                {row.performance ? (
                  <p>
                    {row.performance.basis === 'CASH_FLOW_ADJUSTED' && (
                      <strong>{t('现金流调整口径')} · </strong>
                    )}
                    {t('区间收益')} {percent(row.performance.totalReturn)}
                    {t('· 最大回撤')} {percent(row.performance.maxDrawdown)}
                  </p>
                ) : (
                  <p className="notice">{missingCopy(row.missing, t)}</p>
                )}
                <div className="actions">
                  <button type="button" disabled={pending} onClick={() => view(row, { from, to })}>
                    {t('查看研究详情：')}
                    {row.name}
                  </button>
                  {followButton(row)}
                </div>
                <StrategyHistory
                  client={client}
                  scopes={scopes}
                  row={row}
                  disabled={pending}
                  select={(runId) => view({ strategyId: row.strategyId, runId }, null)}
                />
              </li>
            ))}
          </ul>
          <div className="actions">
            <button
              type="button"
              disabled={pending || list.offset === 0}
              onClick={() => load(Math.max(0, list.offset - list.limit))}
            >
              {t('上一页')}
            </button>
            <span>{t('第 {page} 页', { page: Math.floor(list.offset / list.limit) + 1 })}</span>
            <button
              type="button"
              disabled={pending || list.offset + list.limit >= list.total}
              onClick={() => load(list.offset + list.limit)}
            >
              {t('下一页')}
            </button>
          </div>
        </>
      )}
      {detail && (
        <article
          className="arena-detail"
          ref={resultRef}
          tabIndex={-1}
          aria-label={t('策略记录详情')}
        >
          <h3>
            {detail.row.name}
            {t('· 研究详情')}
          </h3>
          <p>
            {t(kindLabel[detail.row.kind])}
            {t('· 版本')}
            {detail.row.version}
            {t('· 保存于')}
            {detail.row.createdAt}
          </p>
          <p>
            {t('固定版本')} {detail.row.versionId} · {t('记录实际覆盖')}{' '}
            {detail.availableRange.from} — {detail.availableRange.to}
          </p>
          <p className="fine-print">
            {t('固定记录')}
            {detail.row.runId}
            {t('；切换期间只重新读取与计算，不运行模型或策略。金额币种：')}
            {detail.row.currency ?? t('原记录未注明，不推定为美元')}。
          </p>
          <div className="actions">
            <button type="button" disabled={pending} onClick={() => view(detail.row, { from, to })}>
              {t('榜单同区间')}
            </button>
            <button
              type="button"
              disabled={pending || !to}
              onClick={() => view(detail.row, { from: daysBefore(to, 30), to })}
            >
              {t('近30天（截至榜单止日）')}
            </button>
            <button type="button" disabled={pending} onClick={() => view(detail.row, null)}>
              {detail.row.kind === 'BACKTEST' ? t('本次回测以来') : t('本次记录以来')}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                view(detail.row, {
                  from: daysBefore(detail.availableRange.to, 30),
                  to: detail.availableRange.to,
                })
              }
            >
              {t('近30天（截至记录止日）')}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                view(detail.row, {
                  from: daysBefore(detail.availableRange.to, 90),
                  to: detail.availableRange.to,
                })
              }
            >
              {t('近90天（截至记录止日）')}
            </button>
            <button
              type="button"
              disabled={pending || !detail.creationRange}
              onClick={() => {
                if (detail.creationRange) view(detail.row, detail.creationRange);
              }}
            >
              {t('策略创建以来')}
            </button>
            {followButton(detail.row)}
          </div>
          <p className="fine-print">
            {detail.strategyCreatedAt && (
              <>
                {t('策略首版保存于')} {detail.strategyCreatedAt} ·{' '}
              </>
            )}
            {detail.creationRange
              ? t('以首版保存日的 UTC 收盘为起点，止于这份记录的最后收盘。仅计算本份记录。')
              : t('缺少首版时间或创建日与止日的完整估值，无法显示创建以来的结果。')}
          </p>
          <p>
            {t('区间')}
            {detail.range.from}
            {t('至')}
            {detail.range.to}
            {t('（UTC收盘）')}
          </p>
          {detail.row.performance ? (
            <>
              <p>
                {detail.row.performance.basis === 'INITIAL_CAPITAL'
                  ? t('以初始资金为基准，包含首次建仓成本')
                  : detail.row.performance.basis === 'CASH_FLOW_ADJUSTED'
                    ? t('现金流调整口径')
                    : t('起止收盘估值，起日收盘以前的成本已在起点中')}
              </p>
              <dl className="metrics">
                <div>
                  <dt>{t('区间收益')}</dt>
                  <dd>{percent(detail.row.performance.totalReturn)}</dd>
                </div>
                <div>
                  <dt>
                    {detail.row.performance.basis === 'CASH_FLOW_ADJUSTED'
                      ? t('调整路径最大回撤')
                      : t('最大回撤')}
                  </dt>
                  <dd>{percent(detail.row.performance.maxDrawdown)}</dd>
                </div>
                <div>
                  <dt>{t('期末估值')}</dt>
                  <dd>{quantity(detail.row.performance.finalValue)}</dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="notice">{missingCopy(detail.row.missing, t)}</p>
          )}
          <StrategySettlementDetails detail={detail} />
          <StrategyPaperComparison
            key={JSON.stringify([
              accountId,
              selectionRevision,
              scopes,
              detail.row.strategyId,
              detail.row.runId,
              detail.range.from,
              detail.range.to,
            ])}
            client={client}
            scopes={scopes}
            accountId={accountId}
            selectionRevision={selectionRevision}
            detail={detail}
          />
          {detail.cashFlowAdjustment && (
            <StrategyFlowDetails
              key={`${detail.row.runId}:${detail.range.from}:${detail.range.to}`}
              adjustment={detail.cashFlowAdjustment}
              currency={detail.row.currency}
            />
          )}
          <h4>
            {t('期末研究持仓 ·')}
            {detail.asOf}
          </h4>
          {detail.holdings.length ? (
            <ul>
              {detail.holdings.map((p) => (
                <li key={p.symbol}>
                  {p.symbol}：{quantity(p.quantity)}{' '}
                  {p.unit === 'SHARES'
                    ? t('股')
                    : p.unit === 'CONTRACTS'
                      ? t('张合约')
                      : t('复权单位（不是券商股数）')}
                </li>
              ))}
            </ul>
          ) : (
            <p>
              {detail.asOf
                ? t('该记录时点没有持仓。')
                : t('所选止日缺少精确收盘持仓，不沿用更早时点。')}
            </p>
          )}
          <h4>
            {t('区间交易（')}
            {detail.trades.length}）
          </h4>
          <p className="fine-print">
            {t(
              '收盘到收盘期间不含起日交易；本次回测以来包含首次建仓。导入记录从首日收盘开始，不包含首日交易。数量正数为买入、负数为卖出。',
            )}
          </p>
          <ul>
            {detail.trades.map((trade, i) => (
              <li key={i}>
                {trade.date} · {trade.symbol} · {quantity(trade.quantity)}{' '}
                {trade.unit === 'SHARES'
                  ? t('股')
                  : trade.unit === 'CONTRACTS'
                    ? t('张合约')
                    : t('复权单位')}
                {trade.priceCents !== undefined &&
                  ' · ' + t('成交单价') + ' ' + exactMinor(trade.priceCents)}
                {t('· 费用')}
                {trade.feeCents !== undefined
                  ? exactMinor(trade.feeCents)
                  : quantity(trade.fee)} · {trade.reason}{' '}
                {trade.executionId ? t('· 成交 {id}', { id: trade.executionId }) : ''}
              </li>
            ))}
          </ul>
          <details>
            <summary>
              {t('逐日估值（')}
              {detail.points.length}）
            </summary>
            <ul>
              {detail.points.map((p) => (
                <li key={p.date}>
                  {p.date}
                  {t('· 估值')}
                  {quantity(p.value)}
                  {t('· 现金')} {p.cash === null ? t('未知') : quantity(p.cash)}
                </li>
              ))}
            </ul>
          </details>
          {detail.row.kind !== 'BACKTEST' && !detail.reconciliation && (
            <p className="fine-print">
              {t(
                '收益与最大回撤只依据这份记录的收盘观测点，不代表完整盘中路径。未执行成交、仓位变动或费用的全量对账。',
              )}
            </p>
          )}
          <h4>{t('来源')}</h4>
          <p>
            {detail.row.dataAuthority === 'USER_IMPORTED_RECORDS'
              ? t('本人导入；未由券商接口核实。现金流声明仅适用于这份记录。')
              : detail.row.dataAuthority === 'LOCAL_PAPER_FILLS'
                ? t('本机模拟成交，归属和收盘价由本人核对。没有连接券商。')
                : detail.row.dataAuthority}
          </p>
          <ul>
            {detail.sources.map((s, i) => (
              <li key={i}>
                {s.label} · {s.source ?? t('未注明')} · {s.asOf ?? t('时点未知')}
              </li>
            ))}
          </ul>
          <StrategyLocalCapture
            key={detail.row.runId}
            client={client}
            scopes={scopes}
            versionId={detail.row.versionId}
          />
        </article>
      )}
    </div>
  );
}
