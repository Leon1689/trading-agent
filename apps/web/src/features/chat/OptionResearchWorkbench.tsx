import { AlphaOptions } from './AlphaOptions.tsx';
import { TaifexOptions } from './TaifexOptions.tsx';
import { optionResearchInput } from './option-research-input.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { OptionCandidateRules } from '../../../../../packages/contracts/src/option-candidate-screen.ts';
import type { OptionResearchQuery } from '../../../../../packages/contracts/src/option-metrics.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { TaskCard } from '../../shared/task-cards.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';

export function OptionResearchWorkbench({
  client,
  scopes,
}: {
  client: ApiClient;
  scopes: string[];
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [query, setQuery] = useState<OptionResearchQuery | null>(null);
  const [screening, setScreening] = useState(false);
  const [savedRules, setSavedRules] = useState<OptionCandidateRules | null>(null);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  const allowed = scopes.includes('market') && (!screening || scopes.includes('compute'));
  function clear(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setResult(null);
    setQuery(null);
    setSavedRules(null);
    setError(null);
  }
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!allowed) clear();
  }, [allowed]);
  async function run(input: OptionResearchQuery, rules?: OptionCandidateRules): Promise<void> {
    if (!allowed || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setResult(null);
    setError(null);
    try {
      const response = await client.write(
        '/api/tasks/research_market',
        {
          input: {
            question: t('查询 {symbol} 的供应商期权指标；保留来源单位和缺项，不下单。', {
              symbol: input.symbol,
            }),
            options: input,
            ...(rules ? { optionScreening: rules } : {}),
          },
          allowedScopes: rules ? ['market', 'compute'] : ['market'],
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setResult(response);
        setQuery(input);
        setSavedRules(rules ?? null);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    try {
      const form = new FormData(event.currentTarget);
      const { input, rules } = optionResearchInput(form, screening);
      void run(input, rules);
    } catch (failure) {
      setError(failure);
    }
  }
  const failure = result?.missing.find((x) =>
    ['market.optionScreening', 'market.options'].includes(x.field),
  )?.reason;
  const report = result?.task === 'research_market' ? result.data?.optionScreening : undefined;
  const cursor = report
    ? ['PAGE_LIMIT', 'PAGE_FAILED', 'TIME_LIMIT'].includes(report.stopReason)
      ? report.nextCursor
      : undefined
    : result?.task === 'research_market'
      ? result.data?.optionChain?.nextCursor
      : undefined;
  return (
    <section className="panel">
      <button
        type="button"
        data-feature-target="options"
        aria-expanded={open}
        onClick={() => {
          clear();
          setOpen(!open);
        }}
      >
        {open ? t('收起供应商期权指标') : t('查询供应商 IV / Greeks / OI')}
      </button>
      {open && (
        <>
          <AlphaOptions
            client={client}
            allowed={scopes.includes('market')}
            compute={scopes.includes('compute')}
          />
          <TaifexOptions client={client} allowed={scopes.includes('market')} />
          <p>{t('只读行情研究。明确到期范围和方向，不读私人持仓、不默认选择合约、不拟单。')}</p>
          {!allowed && (
            <p role="status">{t('请先在本轮权限中允许行情数据；启用筛选还需要确定性计算。')}</p>
          )}
          <label>
            <input
              type="checkbox"
              checked={screening}
              disabled={busy}
              onChange={(event) => {
                clear();
                setScreening(event.target.checked);
              }}
            />
            {t('按明确流动性条件筛选来源页')}
          </label>
          <form aria-label={t('供应商期权查询')} onChange={clear} onSubmit={submit}>
            <fieldset disabled={busy || !allowed}>
              <legend>{t('合约筛选条件')}</legend>
              <div className="form-grid">
                <label>
                  {t('标的代码')}
                  <input name="symbol" required maxLength={24} />
                </label>
                <label>
                  {t('到期日起')}
                  <input name="from" type="date" required />
                </label>
                <label>
                  {t('到期日止')}
                  <input name="to" type="date" required />
                </label>
                <label>
                  {t('方向')}
                  <select name="right" required defaultValue="">
                    <option value="" disabled>
                      {t('明确选择')}
                    </option>
                    <option value="CALL">CALL</option>
                    <option value="PUT">PUT</option>
                  </select>
                </label>
                <label>
                  {t('每次来源页上限')}
                  <input name="limit" inputMode="numeric" pattern="[0-9]{1,3}" required />
                </label>
              </div>
              {screening && (
                <div className="form-grid">
                  <label>
                    {t('最多读取页数（1–5）')}
                    <input name="maxPages" required inputMode="numeric" pattern="[1-5]" />
                  </label>
                  <label>
                    {t('最多显示候选数（1–100）')}
                    <input name="maxResults" required inputMode="numeric" pattern="[0-9]{1,3}" />
                  </label>
                  <label>
                    {t('报价最长时差（秒）')}
                    <input
                      name="maxQuoteAgeSeconds"
                      required
                      inputMode="numeric"
                      pattern="[0-9]{1,5}"
                    />
                  </label>
                  <label>
                    {t('最大相对价差（如 0.1 为 10%）')}
                    <input name="maxRelativeSpread" required inputMode="decimal" />
                  </label>
                  <label>
                    {t('最低 OI（张）')}
                    <input
                      name="minOpenInterest"
                      required
                      inputMode="numeric"
                      pattern="0|[1-9][0-9]{0,23}"
                    />
                  </label>
                  <label>
                    {t('OI 数据日期不早于')}
                    <input name="openInterestOnOrAfter" type="date" required />
                  </label>
                  <label>
                    <input type="checkbox" name="requireReportedEquity" />
                    {t('仅纳入主档明确的同标的股票合约')}
                  </label>
                  <p>
                    {t(
                      '要求有效合约 ID、活跃且可交易、单一同标的股票占 100%、无延后交收，数量、合约大小和乘数相同。',
                    )}
                  </p>
                  <p>
                    {t(
                      '最多 30 秒，无自动重试。缺报价时间或 OI 日期的合约不进入排名；页数限制不保证完整期权链。',
                    )}
                  </p>
                </div>
              )}
              <button type="submit" className="primary">
                {busy ? t('正在只读查询…') : t('读取期权指标')}
              </button>
            </fieldset>
          </form>
          <ErrorNotice error={error} />
          {allowed &&
            failure &&
            ['AUTH_REQUIRED', 'ACCESS_DENIED', 'UPSTREAM_SCHEMA', 'UNCONFIGURED'].includes(
              failure,
            ) && (
              <p role="alert" className="option-request-error">
                {failure === 'UPSTREAM_SCHEMA'
                  ? t('行情源、合约或时间字段与请求不符。')
                  : failure === 'UNCONFIGURED'
                    ? t('未配置美股期权行情凭据。')
                    : t('本次行情请求被拒绝。请核对所选行情源和账户订阅，未自动切换数据源。')}
              </p>
            )}
          {allowed && result && <TaskCard result={result} />}
          {allowed && query && typeof cursor === 'string' && cursor.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void run({ ...query, cursor }, savedRules ?? undefined);
              }}
            >
              {t('读取下一来源页')}
            </button>
          )}
        </>
      )}
    </section>
  );
}
