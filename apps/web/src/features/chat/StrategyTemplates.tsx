import { canSaveResearch } from './research-permissions.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { createContext, useContext, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { STRATEGY_TEMPLATES } from '../../../../../packages/contracts/src/strategy-rules.ts';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { buildRuleStrategyInput } from './rule-strategy-input.ts';

export const StrategyFieldValues = createContext<Record<string, string> | null>(null);

export type Template = (typeof STRATEGY_TEMPLATES)[number];
export function StrategyField({
  name,
  label,
  proposed,
  placeholder,
}: {
  name: string;
  label: string;
  proposed?: string | number;
  placeholder?: string;
}): ReactNode {
  const t = useI18n();
  const initial = useContext(StrategyFieldValues);
  const value = initial ? (initial[name] ?? '') : proposed;
  return (
    <label>
      {label}
      {!initial && proposed !== undefined && <small>{t('（模板提议，尚未接受）')}</small>}
      <input name={name} required defaultValue={value ?? ''} placeholder={placeholder} />
    </label>
  );
}
export function StrategySelect({
  name,
  label,
  values,
  proposed,
}: {
  name: string;
  label: string;
  values: readonly (readonly [string, string])[];
  proposed?: string;
}): ReactNode {
  const t = useI18n();
  const initial = useContext(StrategyFieldValues);
  const value = initial ? (initial[name] ?? '') : proposed;
  return (
    <label>
      {label}
      {!initial && proposed && <small>{t('（模板提议，尚未接受）')}</small>}
      <select name={name} required defaultValue={value ?? ''}>
        <option value="">{t('请明确选择')}</option>
        {values.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
export function RuleForm({
  template,
  client,
  chatId,
  scopes,
  onResult,
  initialValues,
  onPrepare,
  onMutate,
  canSave = true,
}: {
  initialValues?: Record<string, string>;
  onPrepare?(form: FormData, save: boolean): Promise<void>;
  onMutate?(): void;
  canSave?: boolean;
  template: Template;
  client: ApiClient;
  chatId?: string;
  scopes: string[];
  onResult(result: TaskResult): void;
}): ReactNode {
  const t = useI18n();
  const proposed: Record<string, string | number> = template.proposed;
  const [direction, setDirection] = useState(
    initialValues ? (initialValues.direction ?? '') : String(proposed.direction ?? ''),
  );
  const [frequency, setFrequency] = useState(initialValues?.frequency ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const button = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
      const save = button instanceof HTMLButtonElement && button.value === 'save';
      if (onPrepare) {
        await onPrepare(new FormData(event.currentTarget), save);
        return;
      }
      const input = buildRuleStrategyInput(new FormData(event.currentTarget), template.id, save);
      onResult(
        await client.write(
          '/api/tasks/design_strategy',
          { input, allowedScopes: scopes, ...(chatId ? { chatId } : {}) },
          TaskResultSchema,
        ),
      );
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <StrategyFieldValues.Provider value={initialValues ?? null}>
      <form
        onChange={onMutate}
        className="rule-strategy-form"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <h4>
          {t(template.title)}
          {t('· 参数核对')}
        </h4>
        <p>
          {t(
            '模板仅提供研究结构。下列金额、风险和日历由你明确填写；只有保存为 READY 的固定版本才可进入规则回测，保存本身不运行策略。',
          )}
        </p>
        <fieldset>
          <legend>{t('投资目标与预算')}</legend>
          <div className="form-grid">
            <StrategyField name="name" label={t('策略名称')} />
            <StrategyField name="intent" label={t('你希望此策略解决的问题')} />
            <StrategyField name="objective" label={t('投资目标')} />
            <StrategyField name="budget" label={t('总预算（明确金额）')} />
            <StrategyField name="currency" label={t('预算币种代码')} placeholder={t('例如 USD')} />
            <StrategySelect
              name="riskTolerance"
              label={t('风险偏好')}
              values={[
                ['CONSERVATIVE', t('保守')],
                ['MODERATE', t('中等')],
                ['AGGRESSIVE', t('积极')],
              ]}
            />
            <StrategyField name="horizonMonths" label={t('研究期限（月）')} />
            <StrategyField name="maxPositionWeight" label={t('单一持仓最大占比（0至1）')} />
          </div>
        </fieldset>
        <fieldset>
          <legend>{t('标的与入场规则')}</legend>
          <div className="form-grid">
            <StrategyField name="symbol" label={t('观察标的')} proposed={proposed.symbol} />
            <StrategyField
              name="tradeSymbol"
              label={t('实际交易标的（反向ETF请填ETF代码）')}
              proposed={proposed.tradeSymbol}
            />
            <label>
              {t('方向')}
              {!initialValues && proposed.direction && <small>{t('（模板提议，尚未接受）')}</small>}
              <select
                name="direction"
                required
                value={direction}
                onChange={(event) => setDirection(event.target.value)}
              >
                <option value="">{t('请明确选择')}</option>
                <option value="LONG">{t('买入 / 做多')}</option>
                <option value="SHORT">{t('卖空（需要借券与保证金参数）')}</option>
              </select>
            </label>
            <StrategyField name="positionNotional" label={t('每次入场名义金额（预算币种）')} />
            <StrategyField name="maxPositionNotional" label={t('最大持仓名义金额（预算币种）')} />
            {[
              'FOUNDER_POSITIVE',
              'POLITICIAN_POLICY',
              'CEO_BUYBACK',
              'INVESTOR_ENDORSEMENT',
            ].includes(template.id) && (
              <StrategyField
                name="actor"
                label={t('明确的发言人/账号')}
                proposed={proposed.actor}
              />
            )}
            {template.id === 'POLITICIAN_POLICY' && (
              <StrategyField name="topic" label={t('政策主题')} proposed={proposed.topic} />
            )}
            {template.id === 'EARNINGS_BEAT' && (
              <StrategyField
                name="minimumSurpriseFraction"
                label={t('最小业绩超预期比例（0.1表示10%）')}
              />
            )}
            {['BREAKOUT_HIGH', 'INVERSE_SMA_BREAKDOWN'].includes(template.id) && (
              <StrategyField
                name="lookbackSessions"
                label={t('回看交易日数')}
                proposed={proposed.lookbackSessions}
              />
            )}
            {template.id === 'RSI_RECOVERY' && (
              <>
                <StrategyField name="rsiPeriod" label={t('RSI计算交易日数')} />
                <StrategyField name="rsiThreshold" label={t('RSI上穿阈值（0至100）')} />
              </>
            )}
            {template.id === 'STAGED_DIP' && (
              <>
                <StrategyField
                  name="dropFractions"
                  label={t('1至3批触发跌幅（比例，逗号分隔且递增）')}
                  placeholder={t('由你填写，如0.05,0.10,0.15')}
                />
                <StrategySelect
                  name="dipReference"
                  label={t('跌幅基准')}
                  values={[
                    ['FIRST_SESSION_CLOSE', t('首个交易日收盘')],
                    ['RUNNING_HIGH', t('运行以来最高价')],
                  ]}
                />
                <StrategySelect
                  name="dipReset"
                  label={t('批次重置')}
                  values={[
                    ['NEVER', t('不重置')],
                    ['AFTER_EXIT', t('全部退出后重置')],
                  ]}
                />
              </>
            )}
            {direction === 'SHORT' && (
              <>
                <StrategyField name="annualBorrowRate" label={t('年化借券费率（比例）')} />
                <StrategyField name="initialMarginFraction" label={t('初始保证金比例')} />
                <StrategyField name="maintenanceMarginFraction" label={t('维持保证金比例')} />
              </>
            )}
          </div>
        </fieldset>
        <fieldset>
          <legend>{t('执行日历与数据不足')}</legend>
          <p>
            {t(
              '信号使用所选交易日的收盘资料。交易日和每周星期按纽约当地日期；UTC仅改变时间标记，不改变交易所时刻。休市的指定星期跳过，不自动顺延。入场可以选择下一交易日开盘或收盘；风险每天检查，退出仍按原风险规则，收盘退出信号优先下一开盘。',
            )}
          </p>
          <div className="form-grid">
            <StrategySelect
              name="calendar"
              label={t('交易日历')}
              values={[
                ['XNYS', t('纽约证券交易所 XNYS')],
                ['XNAS', t('纳斯达克 XNAS')],
              ]}
            />
            <StrategySelect
              name="timezone"
              label={t('日历数据时区标记（须与数据一致）')}
              values={[
                ['America/New_York', 'America/New_York'],
                ['UTC', 'UTC'],
              ]}
            />
            <label>
              {t('入场信号检查频率')}
              <select
                name="frequency"
                required
                value={frequency}
                onChange={(event) => setFrequency(event.target.value)}
              >
                <option value="">{t('请明确选择')}</option>
                <option value="DAILY">{t('每个交易日收盘')}</option>
                <option value="WEEKLY">{t('每周指定交易日收盘')}</option>
              </select>
            </label>
            {frequency === 'WEEKLY' && (
              <StrategySelect
                name="weekday"
                label={t('纽约当地星期（休市跳过）')}
                values={[
                  ['1', t('周一')],
                  ['2', t('周二')],
                  ['3', t('周三')],
                  ['4', t('周四')],
                  ['5', t('周五')],
                ]}
              />
            )}
            <StrategySelect
              name="executeAt"
              label={t('入场模拟成交时点')}
              values={[
                ['NEXT_SESSION_OPEN', t('下一交易日开盘（实际09:30）')],
                ['NEXT_SESSION_CLOSE', t('下一交易日收盘（含提前收盘）')],
              ]}
            />
            <StrategySelect
              name="missingData"
              label={t('缺少必要数据时')}
              values={[
                ['BLOCK', t('阻断并说明缺失')],
                ['SKIP', t('跳过该次信号并记录')],
              ]}
            />
          </div>
        </fieldset>
        <fieldset>
          <legend>{t('退出、回撤与风险')}</legend>
          <p>
            {t(
              '可选数值必须明确输入数值或 NONE，空白不是“不限制”。比例0.1表示10%；这不是推荐参数。',
            )}
          </p>
          <div className="form-grid">
            <StrategyField name="takeProfitFraction" label={t('止盈比例，或 NONE')} />
            <StrategyField name="stopLossFraction" label={t('止损比例，或 NONE')} />
            <StrategySelect
              name="exitAt"
              label={t('退出信号判定')}
              values={[
                ['SESSION_CLOSE', t('收盘')],
                ['INTRADAY', t('日内OHLC')],
              ]}
            />
            <StrategySelect
              name="intrabarPolicy"
              label={t('同日同时触及止盈止损')}
              values={[
                ['NONE', t('收盘模式：不适用')],
                ['STOP_FIRST', t('止损优先')],
                ['TAKE_PROFIT_FIRST', t('止盈优先')],
                ['REJECT_AMBIGUOUS', t('拒绝不确定顺序')],
              ]}
            />
            <StrategyField name="maxHoldingSessions" label={t('最多持有交易日，或 NONE')} />
            <StrategyField name="pauseDrawdownFraction" label={t('回撤暂停比例，或 NONE')} />
            <StrategySelect
              name="pauseAction"
              label={t('暂停时的持仓处理')}
              values={[
                ['BLOCK_NEW_ENTRIES', t('阻止新入场，保留既有退出规则')],
                ['EXIT_NEXT_OPEN', t('下一开盘退出')],
              ]}
            />
            <StrategySelect
              name="resume"
              label={t('暂停后的恢复方式')}
              values={[['MANUAL', t('必须由本人手动恢复')]]}
            />
            <StrategyField
              name="earningsExclusionSessions"
              label={t('财报排除交易日数（明确0至20）')}
            />
          </div>
        </fieldset>
        <label className="check">
          <input type="checkbox" name="accepted" />
          {t(
            '我逐项核对了以上提议、金额、规则、日历和风险参数，接受这些值作为我的研究规则；这不授权券商下单。',
          )}
        </label>
        <ErrorNotice error={error} />
        <div className="actions">
          <button type="submit" value="preview" disabled={busy}>
            {t('预览规则与缺失项')}
          </button>
          <button
            type="submit"
            value="save"
            disabled={busy || !canSave || !canSaveResearch(scopes)}
          >
            {t('保存本人已核对的策略版本')}
          </button>
          {!canSaveResearch(scopes) && (
            <p className="fine-print">{t('保存需要开启「私人研究与策略」和「研究写入」。')}</p>
          )}
        </div>
      </form>
    </StrategyFieldValues.Provider>
  );
}
export function StrategyTemplates({
  client,
  chatId,
  scopes,
  onResult,
}: {
  client: ApiClient;
  chatId?: string;
  scopes: string[];
  onResult(result: TaskResult): void;
}): ReactNode {
  const t = useI18n();
  const [selected, setSelected] = useState<Template | null>(null);
  return (
    <details className="strategy-templates">
      <summary data-feature-target="templates">{t('13种事件与技术策略模板')}</summary>
      <p>
        {t(
          '选择模板只打开规则表单，不会创建订单或自动采用示例的资金参数。事件类需要可核验历史事件，技术类需要真实复权OHLC和交易日历。',
        )}
      </p>
      <div className="template-grid">
        {STRATEGY_TEMPLATES.map((template) => (
          <button
            type="button"
            key={template.id}
            aria-pressed={selected?.id === template.id}
            onClick={() => setSelected(template)}
          >
            <strong>{t(template.title)}</strong>
            <small>{template.category}</small>
          </button>
        ))}
      </div>
      {selected && (
        <RuleForm
          key={selected.id}
          template={selected}
          client={client}
          chatId={chatId}
          scopes={scopes}
          onResult={onResult}
        />
      )}
    </details>
  );
}
