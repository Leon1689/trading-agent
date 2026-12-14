import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { portfolioExposureInput } from './portfolio-exposure-input.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { document } from '../../shared/models.ts';
import { PortfolioExposureReport } from './PortfolioExposureReport.tsx';
export function PortfolioExposureWorkbench({ client }: { client: ApiClient }): ReactNode {
  const t = useI18n();
  const format = {
    baseCurrency: t('三位币种代码'),
    valuationAt: t('ISO时间，含时区'),
    maxAgeSeconds: t('整数秒，必须明确'),
    maxGrossWeight: t('0到1的小数字符串'),
    inputSource: t('材料来源说明'),
    positions: [
      {
        accountRef: t('来源账户引用'),
        positionRef: t('该账户内唯一持仓引用'),
        instrumentId: t('稳定合约身份'),
        symbol: t('展示代码'),
        assetClass: 'STOCK / ETF / OPTION / OTHER',
        currency: t('三位币种代码'),
        signedMarketValue: t('带正负号的市值小数字符串；未知填null'),
        valuedAt: t('ISO时间或null'),
        mapping: {
          source: t('股票底层映射依据'),
          asOf: t('ISO时间'),
          underlying: { id: t('稳定底层身份'), label: t('显示名称') },
        },
        composition: null,
      },
    ],
    fx: [
      {
        from: t('原币种'),
        to: t('与baseCurrency相同'),
        rate: t('1原币种兑换多少基准币种，正数字符串'),
        asOf: t('ISO时间'),
        source: t('汇率来源'),
      },
    ],
  };

  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  function clear(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setResult(null);
    setError(null);
  }
  useEffect(() => () => request.current?.abort(), []);
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!allowed || request.current) return;
    const form = new FormData(event.currentTarget);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setResult(null);
    setError(null);
    try {
      const input = portfolioExposureInput(String(form.get('exposure') ?? ''));
      const response = await client.write(
        '/api/tasks/research_market',
        {
          input: {
            question: '核对所提供材料的重复底层敞口、币种与时点，不读取账户或改变仓位。',
            calculation: { portfolioExposure: input },
          },
          allowedScopes: ['compute', 'portfolio'],
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setResult(response);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <section className="panel" aria-label={t('重复敞口材料研究')}>
      <h3>{t('核对重复底层敞口与汇率')}</h3>
      <p>
        {t(
          '粘贴明确来源的固定材料。身份和ETF成分由材料声明，不按代码猜测；本次不自动读取所选账户。金额、权重和汇率使用十进制字符串，无隐含默认值。',
        )}
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={allowed}
          onChange={(event) => {
            clear();
            setAllowed(event.target.checked);
          }}
        />
        {t('允许本次私人持仓材料与确定性计算；不授予券商读取或交易执行。')}
      </label>
      <details>
        <summary>{t('查看材料格式与单位')}</summary>
        <p>
          {t(
            '最多100条持仓。accountRef + positionRef必须唯一；同一instrumentId的底层映射需一致。股票填mapping，composition为null；ETF填composition且mapping为null；期权与其他资产两项为null。未知市值或时点明确填null。',
          )}
        </p>
        <pre>{JSON.stringify(format, null, 2)}</pre>
        <p>
          {t(
            'ETF composition格式：basis为LONG_ONLY_EQUITY_NAV_WEIGHTS，另填source、asOf、components数组；每项含id、label、weight（正小数字符串）。权重合计不能超过1；不足1保留未知余量。仅一层股票权重，不支持杠杆或嵌套基金。汇率数组可为空，但跨币种缺汇率会保留未知。',
          )}
        </p>
      </details>
      <form
        aria-label={t('敞口来源材料')}
        onChange={clear}
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <fieldset disabled={busy}>
          <label>
            {t('固定来源材料 JSON')}
            <textarea name="exposure" required rows={10} maxLength={200000} spellCheck={false} />
          </label>
          <button type="submit" disabled={!allowed}>
            {busy ? t('正在核对…') : t('计算重复敞口')}
          </button>
        </fieldset>
      </form>
      <ErrorNotice error={error} />
      {result?.task === 'research_market' && (
        <>
          {document(result.data?.calculation).portfolioExposure ? (
            <PortfolioExposureReport value={document(result.data?.calculation).portfolioExposure} />
          ) : (
            <p role="status">{t('未形成敞口报告。')}</p>
          )}
          {result.missing.length > 0 && (
            <ul>
              {result.missing.map((item, index) => (
                <li key={index}>
                  {item.field}：{item.reason}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
