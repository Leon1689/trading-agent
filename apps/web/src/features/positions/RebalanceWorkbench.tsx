import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { document } from '../../shared/models.ts';
import { buildRebalanceInput } from './rebalance-input.ts';
import { RebalanceReport } from './RebalanceReport.tsx';

export function RebalanceWorkbench({ client }: { client: ApiClient }): ReactNode {
  const t = useI18n();
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function invalidate(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setResult(null);
    setError(null);
  }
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
      const response = await client.write(
        '/api/tasks/research_market',
        {
          input: buildRebalanceInput(form),
          allowedScopes: ['compute'],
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
    <section className="panel" aria-label={t('再平衡情景研究')}>
      <h3>{t('核对目标权重与调整差额')}</h3>
      <p>
        {t(
          '独立 USD 情景：请逐项填写已核对的数据，零持仓标的也要填写价格。不读取当前账户，不自动采用示例或市场价格。',
        )}
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={allowed}
          onChange={(event) => {
            invalidate();
            setAllowed(event.target.checked);
          }}
        />
        {t('允许本次确定性计算；不授予券商读取、订单拟定或交易执行。')}
      </label>
      <form
        aria-label={t('再平衡情景参数')}
        onChange={invalidate}
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <fieldset disabled={busy}>
          <legend>{t('输入来源与计算条件')}</legend>
          <div className="form-grid">
            <label>
              {t('币种')}
              <select name="currency" required defaultValue="">
                <option value="" disabled>
                  {t('明确选择')}
                </option>
                <option value="USD">{t('USD · 单币种研究')}</option>
              </select>
            </label>
            <label>
              {t('情景现金')}
              <input name="cash" inputMode="decimal" required placeholder={t('无现金填写 0')} />
            </label>
            <label>
              {t('每笔预计费用')}
              <input
                name="estimatedFeePerOrder"
                inputMode="decimal"
                required
                placeholder={t('无费用也需填写 0')}
              />
            </label>
            <label>
              {t('最小交易金额')}
              <input
                name="minimumTradeValue"
                inputMode="decimal"
                required
                placeholder={t('无门槛也需填写 0')}
              />
            </label>
            <label>
              {t('数据时间（ISO，含时区）')}
              <input name="asOf" required placeholder={t('例如 2026-12-06T16:00:00-05:00')} />
            </label>
            <label>
              {t('数据来源声明')}
              <input
                name="inputSource"
                maxLength={300}
                required
                placeholder={t('例如：自己核对的固定快照；不填写密钥')}
              />
            </label>
          </div>
          <label>
            {t('逐行填写：代码,整数股数,单股价格,目标权重小数')}
            <textarea
              name="assets"
              required
              rows={5}
              maxLength={30000}
              placeholder={t(
                '不带表头；每行一个标的。50%权重填0.5。所有当前持仓都须列出；目标为零明确填0。',
              )}
            />
          </label>
          <p className="fine-print">
            {t(
              '仅多头股票整股；每股价格最多两位小数。目标股票权重合计大于0且不超过1，剩余为现金。暂不处理其他币种、空头、期权、ETF成分穿透或已挂订单占用。',
            )}
          </p>
          <button type="submit" className="primary" disabled={!allowed}>
            {busy ? t('正在计算…') : t('生成再平衡研究')}
          </button>
        </fieldset>
      </form>
      <ErrorNotice error={error} />
      {result?.task === 'research_market' && (
        <>
          {document(result.data?.calculation).rebalance ? (
            <RebalanceReport value={document(result.data?.calculation).rebalance} />
          ) : (
            <p role="status">{t('未形成研究结果，请先补齐以下缺项。')}</p>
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
