import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  TaskResultSchema,
  type TaskResult,
} from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { TaskCard } from '../../shared/task-cards.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';
import { filingInput, filingResponse } from './filing-input.ts';

function IssuerFields({ index }: { index: number }): ReactNode {
  const t = useI18n();
  return (
    <fieldset className="filing-issuer">
      <legend>
        {t('发行人')} {index + 1}
      </legend>
      <div className="filing-inputs">
        <label>
          {t('股票代码')}
          <input
            name={'issuerSymbol' + index}
            required
            maxLength={24}
            autoCapitalize="characters"
          />
        </label>
        <label>
          {t('发行人 CIK')}
          <input name={'issuerCik' + index} required maxLength={10} inputMode="numeric" />
        </label>
        <label>
          {t('申报编号（可选）')}
          <input
            name={'issuerAccession' + index}
            maxLength={20}
            placeholder="0000000000-00-000000"
          />
        </label>
      </div>
      <details>
        <summary>{t('添加总市值情景（仅年报）')}</summary>
        <p>
          {t(
            '请填写总额、币种和带时区的时点。使用申报受理之后的同一时点。情景由你输入，未经行情核实。',
          )}
        </p>
        <div className="filing-inputs">
          <label>
            {t('情景总市值')}
            <input name={'issuerValue' + index} inputMode="decimal" maxLength={57} />
          </label>
          <label>
            {t('总市值币种')}
            <input name={'issuerCurrency' + index} maxLength={3} placeholder="USD" />
          </label>
          <label>
            {t('估值时间')}
            <input name={'issuerTime' + index} placeholder="2025-03-03T21:00:00Z" />
          </label>
        </div>
      </details>
    </fieldset>
  );
}
export function FilingsWorkbench({
  client,
  scopes,
  chatId,
}: {
  client: ApiClient;
  scopes: string[];
  chatId?: string | undefined;
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<AbortController | null>(null);
  const allowed = scopes.includes('market') && scopes.includes('compute');
  function clear(): void {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setResult(null);
    setError(null);
  }
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!allowed) clear();
  }, [allowed]);
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (request.current || !allowed) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const q = filingInput(new FormData(event.currentTarget), count);
      const next = await client.write(
        '/api/tasks/research_market',
        {
          input: {
            question: t('核对公开财报和同期间盈利、风险与估值情景，列出原始出处及缺项。'),
            filingResearch: q,
          },
          allowedScopes: ['market', 'compute'],
          ...(chatId ? { chatId } : {}),
        },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (request.current === controller && !controller.signal.aborted) {
        filingResponse(next, q);
        setResult(next);
      }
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
    <section className="panel filing-workbench" aria-label={t('公开财报研究')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          clear();
          setCount(1);
          setOpen(!open);
        }}
      >
        {open ? t('收起财报比较') : t('打开财报比较')}
      </button>
      {open && (
        <>
          <h3>{t('公开财报研究')}</h3>
          <p>
            {t(
              '按相同起止日和币种核对美国会计准则下的三表。支持 1 至 8 家公司。若同一期间有修订，请按结果中的编号选择具体申报。',
            )}
          </p>
          <p className="fine-print">
            {t('仅查 SEC 近期申报。公开来源须由部署方启用，大型文件受读取上限约束。')}
          </p>
          {!allowed && <p role="status">{t('请先允许本轮市场数据和计算权限。')}</p>}
          <form onSubmit={(e) => void submit(e)} onChange={clear}>
            <fieldset disabled={!allowed || busy}>
              <legend>{t('统一报告期与币种')}</legend>
              <div className="filing-inputs">
                <label>
                  {t('报告期开始')}
                  <input type="date" name="filingFrom" required />
                </label>
                <label>
                  {t('报告期结束')}
                  <input type="date" name="filingTo" required />
                </label>
                <label>
                  {t('财务期间')}
                  <select name="filingPeriod">
                    <option value="FY">FY · 10-K</option>
                    {['Q1', 'Q2', 'Q3'].map((v) => (
                      <option key={v} value={v}>
                        {v} · 10-Q
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('财报币种')}
                  <input name="filingCurrency" defaultValue="USD" required maxLength={3} />
                </label>
              </div>
              {Array.from({ length: count }, (_, i) => (
                <IssuerFields key={i} index={i} />
              ))}
              <div className="filing-controls">
                <button
                  type="button"
                  disabled={count >= 8}
                  onClick={() => {
                    clear();
                    setCount(count + 1);
                  }}
                >
                  {t('添加发行人')}
                </button>
                <button
                  type="button"
                  disabled={count <= 1}
                  onClick={() => {
                    clear();
                    setCount(count - 1);
                  }}
                >
                  {t('移除末位发行人')}
                </button>
                <button type="submit">{busy ? t('正在核对申报…') : t('读取并比较财报')}</button>
              </div>
            </fieldset>
          </form>
          {busy && (
            <button type="button" onClick={clear}>
              {t('取消读取')}
            </button>
          )}
          <ErrorNotice error={error} />
          {allowed && result && (
            <TaskCard
              key={result.taskId}
              client={client}
              result={result}
              scopes={['market', 'compute']}
            />
          )}
        </>
      )}
    </section>
  );
}
