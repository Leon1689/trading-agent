import { needsAlphaCompute } from '../../../../../packages/contracts/src/alpha-options.ts';
import type { AlphaPage } from '../../../../../packages/contracts/src/alpha-options.ts';
import { alphaInput } from './daily-options-input.ts';
import { AlphaReport } from './research/AlphaReport.tsx';
import { useState, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import type { ApiClient } from '../../shared/api.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaifexPage } from '../../../../../packages/contracts/src/taifex-options.ts';
import { TaifexReport } from './research/TaifexReport.tsx';
import { taifexInput } from './taifex-input.ts';
import './daily-data.css';
const sourceFailures = new Map<string, MessageKey>([
  ['ACCESS_DENIED', '交易所拒绝了这次读取，未取得行情。'],
  ['AUTH_REQUIRED', '交易所拒绝了这次读取，未取得行情。'],
  ['RESPONSE_TOO_LARGE', '日表超过下载上限，请检查 providers.limits.maxBytes。'],
  ['UNCONFIGURED', 'TAIFEX 尚未启用。请检查 providers.taifex.enabled。'],
  ['RATE_LIMITED', '交易所暂时限制请求频率，请稍后再试。'],
  ['UPSTREAM_SCHEMA', '日表的日期、合约或数据格式无法核实。'],
]);

const alphaFailures = new Map<string, MessageKey>([
  ['UNCONFIGURED', '请先配置历史期权来源或检查专用凭证。'],
  ['DEMO_SCOPE', '公开演示仅支持 IBM，交易日请留空。'],
  ['UPSTREAM_REJECTED', '来源未接受请求，请核对历史期权权限、配额与交易日。'],
  ['AUTH_REQUIRED', '来源未接受请求，请核对历史期权权限、配额与交易日。'],
  ['ACCESS_DENIED', '来源未接受请求，请核对历史期权权限、配额与交易日。'],
  ['UPSTREAM_SCHEMA', '无法核对历史期权的合约代码、日期或指标。'],
  ['RESPONSE_TOO_LARGE', '日表超过下载上限，请检查 providers.limits.maxBytes。'],
  ['SNAPSHOT_EXPIRED', '快照已失效或与请求不符，请重新读取日表。'],
]);
function Fields({ alpha }: { alpha: boolean }): ReactNode {
  const t = useI18n();
  return (
    <>
      <legend>{alpha ? t('美股历史期权链') : t('台指与台积电标准期权')}</legend>
      {alpha ? (
        <>
          <label>
            {t('美股代码')}
            <input name="symbol" maxLength={6} autoCapitalize="characters" placeholder="IBM" />
          </label>
          <label>
            {t('交易日（可选）')}
            <input type="date" name="tradingDay" min="2008-01-02" />
          </label>
          <label>
            {t('最低行权价')}
            <input name="strikeFrom" maxLength={9} inputMode="decimal" />
          </label>
          <label>
            {t('最高行权价')}
            <input name="strikeThrough" maxLength={9} inputMode="decimal" />
          </label>
          <label>
            {t('最低买量（来源单位）')}
            <input name="minBidSize" inputMode="numeric" maxLength={28} />
          </label>
          <label>
            {t('最低卖量（来源单位）')}
            <input name="minAskSize" inputMode="numeric" maxLength={28} />
          </label>
        </>
      ) : (
        <label>
          {t('交易所合约')}
          <select name="product">
            <option value="TXO">TXO · {t('台指期权')}</option>
            <option value="CDO">CDO · 2330 · {t('台积电标准期权')}</option>
          </select>
        </label>
      )}
      <label>
        {t('合约方向')}
        <select name="side">
          <option value="BOTH">{t('看涨与看跌')}</option>
          <option value="CALL">{t('看涨')}</option>
          <option value="PUT">{t('看跌')}</option>
        </select>
      </label>
      {!alpha && (
        <label>
          {t('到期月份或周别')}
          <input
            name="series"
            autoCapitalize="characters"
            maxLength={8}
            placeholder="YYYYMM / YYYYMMW2"
          />
        </label>
      )}
      <label>
        {t('最早到期日')}
        <input type="date" name="expiryFrom" />
      </label>
      <label>
        {t('最晚到期日')}
        <input type="date" name="expiryThrough" />
      </label>
      <label>
        {t('最少剩余日历天')}
        <input
          name="minDte"
          inputMode="numeric"
          maxLength={alpha ? 4 : 3}
          placeholder={alpha ? '0–7300' : '0–730'}
        />
      </label>
      <label>
        {t('最多剩余日历天')}
        <input
          name="maxDte"
          inputMode="numeric"
          maxLength={alpha ? 4 : 3}
          placeholder={alpha ? '0–7300' : '0–730'}
        />
      </label>
      <label>
        {t('最低成交量（张）')}
        <input name="minVolume" inputMode="numeric" maxLength={28} />
      </label>
      <label>
        {t('最低未平仓量（张）')}
        <input name="minOI" inputMode="numeric" maxLength={28} />
      </label>
      <label>
        {alpha ? t('最大价差（来源报价单位）') : t('最大买卖价差（点）')}
        <input name="maxSpread" inputMode="decimal" maxLength={27} />
      </label>
      <label className="daily-check">
        <input type="checkbox" name="twoSided" />
        {t('仅保留双边正报价')}
      </label>
      <label>
        {t('排序方式')}
        <select name="sort">
          <option value="EXPIRY">{t('到期日从近到远')}</option>
          <option value="VOLUME">{t('成交量从高到低')}</option>
          <option value="OI">{t('未平仓量从高到低')}</option>
          <option value="STRIKE">{t('行权价从低到高')}</option>
        </select>
      </label>
      <label>
        {t('最多返回合约数')}
        <input name="limit" inputMode="numeric" maxLength={5} placeholder="1–25000" />
      </label>
      <label>
        {t('每页条数')}
        <select name="size">
          {[5, 10, 20, 50].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
    </>
  );
}
export function DailyOptionsForm({
  client,
  source,
  compute,
}: {
  client: ApiClient;
  source: 'alphaOptions' | 'taifex';
  compute: boolean;
}): ReactNode {
  const alpha = source === 'alphaOptions';
  const t = useI18n();
  const form = useRef<HTMLFormElement>(null);
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<string>();
  const [data, setData] = useState<TaifexPage | AlphaPage | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [message, setMessage] = useState<MessageKey | ''>('');
  useEffect(() => () => request.current?.abort(), []);
  function clear(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setData(null);
    setError(null);
    setMessage('');
  }
  async function load(page: number, refresh = false): Promise<void> {
    if (request.current || !form.current) return;
    const query = (alpha ? alphaInput : taifexInput)(
      new FormData(form.current),
      page,
      refresh ? undefined : snapshot,
    );
    clear();
    if (!query.success) {
      setMessage(
        alpha
          ? '请核对标的、日期、行权价、数量与筛选范围。'
          : '请核对日期、期限、数量和价差。数量须为整数。',
      );
      return;
    }
    const calculate = 'symbol' in query.data && needsAlphaCompute(query.data);
    if (calculate && !compute) {
      setMessage('期限或流动性筛选需要另行允许确定性计算。');
      return;
    }
    if (refresh) setSnapshot(undefined);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const response = await client.write(
        '/api/tasks/research_market',
        {
          input: {
            question: alpha
              ? t('核对美股历史期权日表及来源指标。')
              : t('查询交易所期权日表，按合约和交易日核对来源。'),
            [source]: query.data,
          },
          allowedScopes: calculate ? ['market', 'compute'] : ['market'],
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted || request.current !== controller) return;
      const r =
        response.task === 'research_market' && response.status !== 'BLOCKED'
          ? response.data?.[source]
          : undefined;
      if (!r || JSON.stringify(r.query) !== JSON.stringify(query.data)) {
        const failures = alpha ? alphaFailures : sourceFailures;
        const reason = response.missing.find((x) => x.field === source && failures.has(x.reason));
        setMessage(
          (reason && failures.get(reason.reason)) ??
            (query.data.snapshot
              ? '快照已失效或与请求不符，请重新读取日表。'
              : alpha
                ? '无法核对历史期权的合约代码、日期或指标。'
                : '无法核对日表。检查 TAIFEX 开关、单次下载上限和网络后重试。'),
        );
        setSnapshot(undefined);
        return;
      }
      setData(r);
      setSnapshot(r.snapshot);
    } catch (e) {
      if (!controller.signal.aborted) setError(e);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <>
      <p>
        {alpha
          ? t('公开演示仅支持 IBM，交易日请留空。')
          : t('仅查一般时段。公开日表有延迟，不读取账户或拟单。')}
      </p>
      {alpha && (
        <p>
          {t('指定日期和其他标的需要独立授权。历史数据仅供研究。')}
          {!compute && t('期限或流动性筛选需要另行允许确定性计算。')}
        </p>
      )}
      <form
        noValidate
        ref={form}
        onChange={(e) => {
          clear();
          if (
            (e.target instanceof HTMLSelectElement && e.target.name === 'product') ||
            (e.target instanceof HTMLInputElement &&
              ['symbol', 'tradingDay'].includes(e.target.name))
          )
            setSnapshot(undefined);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          void load(1);
        }}
      >
        <fieldset disabled={busy}>
          <Fields alpha={alpha} />
        </fieldset>
        <p>{t('期限按行情交易日计算。价差筛选要求正的双边报价。')}</p>
        <div className="daily-actions">
          <button type="submit" className="primary" disabled={busy}>
            {busy ? t('正在读取来源…') : snapshot ? t('在本次快照中筛选') : t('读取期权日表')}
          </button>
          {snapshot && (
            <button type="button" disabled={busy} onClick={() => void load(1, true)}>
              {t('刷新盘后数据')}
            </button>
          )}
          {busy && (
            <button type="button" onClick={clear}>
              {t('取消本次读取')}
            </button>
          )}
        </div>
      </form>
      <ErrorNotice error={error} />
      {message && <p role="alert">{t(message)}</p>}
      {data && (
        <>
          <div className="daily-pager">
            <button
              type="button"
              disabled={data.query.page === 1}
              onClick={() => void load(data.query.page - 1)}
            >
              {t('前一页')}
            </button>
            <button
              type="button"
              disabled={data.query.page * data.query.size >= data.selected}
              onClick={() => void load(data.query.page + 1)}
            >
              {t('后一页')}
            </button>
          </div>
          {alpha ? <AlphaReport value={data} /> : <TaifexReport value={data} />}
        </>
      )}
    </>
  );
}
