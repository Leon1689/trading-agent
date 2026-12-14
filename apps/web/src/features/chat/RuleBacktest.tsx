import { canSaveResearch, researchReadKey } from './research-permissions.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { StrategyVersionSchema } from '../../../../../packages/contracts/src/trading-library.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { TaskCard } from '../../shared/task-cards.tsx';
import { ErrorNotice } from '../../shared/ui.tsx';
import { buildRuleBacktestInput, readRuleBacktestFile } from './rule-backtest-input.ts';

export function RuleBacktest({
  value,
  scopes,
  client,
}: {
  value: unknown;
  scopes: string[];
  client: ApiClient;
}): ReactNode {
  const t = useI18n();
  const version = StrategyVersionSchema.safeParse(value);
  if (!version.success || !version.data.fields.rulePlan) return null;
  if (version.data.status !== 'READY') return <p>{t('先补齐并接受策略规则，才能回测此版本。')}</p>;
  if (
    !['compute', 'portfolio', ...version.data.requiredScopes].every((scope) =>
      scopes.includes(scope),
    )
  )
    return <p>{t('规则回测需要确定性计算、私人研究及此版本的原权限范围。')}</p>;
  return (
    <Run
      key={`${version.data.id}:${researchReadKey(scopes)}`}
      versionId={version.data.id}
      version={version.data.version}
      client={client}
      scopes={scopes}
    />
  );
}

function Run({
  versionId,
  version,
  client,
  scopes,
}: {
  versionId: string;
  version: number;
  client: ApiClient;
  scopes: string[];
}): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  function clear(): void {
    current.current?.abort();
    setResult(null);
    setError(null);
    setBusy(false);
  }
  async function run(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    clear();
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    try {
      const file = form.get('ruleData');
      if (!(file instanceof File)) throw new UiInputError('请先选择规则数据文件。');
      const input = buildRuleBacktestInput(
        versionId,
        form,
        await readRuleBacktestFile(file, controller.signal),
      );
      const response = await client.write(
        '/api/tasks/backtest_strategy',
        { input, allowedScopes: scopes },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) setResult(response);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section aria-label={t('固定版本规则回测')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          clear();
          setOpen(!open);
        }}
      >
        {open ? t('关闭规则回测') : t('回测此固定规则版本')}
      </button>
      {open && (
        <>
          <p>
            {t('回放策略版本')}
            {version}
            {t('。日期、资金、费用与基准必须明确填写；不启动监控或下单。历史版本也可独立回测。')}
          </p>
          <p>
            {t(
              'JSON需包含 currency、calendarComplete、calendar、timezone、sessions、bars、priceBasis、events、eventsComplete、source、asOf、shareMode、endPosition。OHLC、日历及事件均为本人提供的研究数据，来源与“已验证”标签未独立核实。缺少资料会拒绝，不补样例。',
            )}
          </p>
          <p>
            {t(
              '数据还需包含回测起日前足够的交易日，供均线或突破指标预热；预热数据不计入回测收益。',
            )}
          </p>
          <form
            onChange={clear}
            onSubmit={(event) => {
              void run(event);
            }}
          >
            <label>
              {t('规则回测数据 JSON')}
              <input name="ruleData" type="file" accept=".json,application/json" required />
            </label>
            <div className="form-grid">
              <label>
                {t('回测起日')}
                <input type="date" name="from" required />
              </label>
              <label>
                {t('回测止日')}
                <input type="date" name="to" required />
              </label>
              <label>
                {t('初始资金（策略币种）')}
                <input name="capital" inputMode="decimal" required />
              </label>
              <label>
                {t('单边费用（基点）')}
                <input name="costBps" inputMode="decimal" required />
              </label>
              <label>
                {t('年化无风险利率（小数）')}
                <input name="annualRiskFreeRate" inputMode="decimal" required />
              </label>
              <label>
                {t('每年观察期数')}
                <input name="periodsPerYear" inputMode="numeric" required />
              </label>
              <label>
                {t('基准标的（不比较请明确 NONE）')}
                <input name="benchmark" required />
              </label>
            </div>
            <label className="check">
              <input type="checkbox" name="acknowledged" required />
              {t(
                '我已核对完整日历、复权、事件可见时点、币种及数量单位；这些是输入声明，不是券商行情认证。',
              )}
            </label>
            <label className="check">
              <input
                type="checkbox"
                key={String(canSaveResearch(scopes))}
                name="saveRun"
                disabled={!canSaveResearch(scopes)}
              />
              {t('将本次输入、结果和数据校验值保存为不可变回测记录')}
            </label>
            {!canSaveResearch(scopes) && (
              <p className="fine-print">{t('保存需要开启「私人研究与策略」和「研究写入」。')}</p>
            )}
            <button type="submit" disabled={busy}>
              {busy ? t('正在回放历史规则') : t('运行此版本历史回测')}
            </button>
            {busy && (
              <button type="button" onClick={clear}>
                {t('取消等待回测')}
              </button>
            )}
          </form>
          <ErrorNotice error={error} />
          {result && (
            <>
              <p>
                {result.task === 'backtest_strategy' && result.data?.runSaved && result.data.runId
                  ? t('已保存回测 {id}', { id: result.data.runId })
                  : t('本次结果尚未保存为历史记录。')}
              </p>
              <TaskCard result={result} client={client} scopes={scopes} />
            </>
          )}
        </>
      )}
    </section>
  );
}
