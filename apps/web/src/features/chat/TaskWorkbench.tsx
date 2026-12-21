import { StockSentence } from './StockSentence.tsx';
import {
  isIbkrPaperAccountId,
  ibkrPaperAccountPattern,
} from '../../../../../packages/contracts/src/account-id.ts';
import { PredictionSelection } from './research/PredictionSelection.tsx';
import { StrategyClarification } from './StrategyClarification.tsx';
import { OrderStudy } from './OrderStudy.tsx';
import { canSaveResearch } from './research-permissions.ts';
import type { MessageKey } from '../../shared/messages.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { BacktestFields } from './BacktestFields.tsx';
import { ResearchFields } from './research/ResearchFields.tsx';
import { useEffect, useRef, useState } from 'react';
import type { WheelResearchContext } from '../positions/WheelHoldingsBrief.tsx';
import type { FormEvent, ReactNode } from 'react';
import { TaskResultSchema } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { buildTaskInput } from './task-input.ts';
import type { TaskFormKind } from './task-input.ts';
import { WheelDeltaFields } from './WheelDeltaFields.tsx';
import { WheelScenarioFields } from './WheelScenarioFields.tsx';

function Field({
  name,
  label,
  type = 'text',
  required = false,
  placeholder,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  placeholder?: string;
}): ReactNode {
  return (
    <label>
      {label}
      <input name={name} type={type} required={required} step="any" placeholder={placeholder} />
    </label>
  );
}
const labels: Record<TaskFormKind, MessageKey> = {
  research: '证券研究',
  valuation: '期权计算',
  wheel: 'Wheel持仓',
  cc: 'CC滚动',
  csp: 'CSP分析',
  strategy: '策略与组合设计',
  backtest: '历史回测',
  order: '拟定订单',
  prediction: '预测市场',
  reconcile: '账户核对',
};

export function TaskWorkbench({
  selectionRevision,
  client,
  scopes,
  accountId,
  recentQuestion,
  chatId,
  onResult,
  fixedWheelContext,
}: {
  client: ApiClient;
  scopes: string[];
  accountId: string;
  selectionRevision?: number;
  recentQuestion?: string;
  chatId?: string;
  onResult: (result: TaskResult) => void;
  fixedWheelContext?: WheelResearchContext;
}): ReactNode {
  const t = useI18n();
  const [kind, setKind] = useState<TaskFormKind>(fixedWheelContext?.kind ?? 'research');
  const [study, setStudy] = useState(false);
  const [assetClass, setAssetClass] = useState('STOCK');
  const [valuationMode, setValuationMode] = useState('PRICE');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const form = new FormData(event.currentTarget);
    const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
    const save = submitter instanceof HTMLButtonElement && submitter.value === 'save';
    setError(null);
    setBusy(true);
    try {
      const task = buildTaskInput(kind, form, save);
      const result = await client.write(
        `/api/tasks/${task.name}`,
        { input: task.input, allowedScopes: scopes, ...(chatId ? { chatId } : {}) },
        TaskResultSchema,
        'POST',
        controller.signal,
      );
      if (!controller.signal.aborted) onResult(result);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (request.current === controller) request.current = null;
    }
  }
  return (
    <details className="task-workbench" open={fixedWheelContext ? true : undefined}>
      <summary>
        {t('研究与交易任务')}
        <span className="muted">{t('直接调用确定性工具，不依赖模型可用')}</span>
      </summary>
      {!fixedWheelContext && (
        <div className="task-picker" role="group" aria-label={t('选择任务')}>
          {(Object.keys(labels) as TaskFormKind[]).map((key) => (
            <button
              key={key}
              type="button"
              data-feature-target={`task-${key}`}
              aria-pressed={key === kind}
              onClick={() => {
                request.current?.abort();
                request.current = null;
                setBusy(false);
                setKind(key);
                setError(null);
              }}
            >
              {t(labels[key])}
            </button>
          ))}
        </div>
      )}
      {kind === 'strategy' && (
        <StrategyClarification
          client={client}
          scopes={scopes}
          chatId={chatId}
          recentQuestion={recentQuestion}
          onResult={onResult}
        />
      )}
      {kind === 'order' && (
        <div className="actions">
          <button
            type="button"
            aria-pressed={!study}
            disabled={busy}
            onClick={() => {
              setStudy(false);
              setError(null);
            }}
          >
            {t('单腿限价拟单')}
          </button>
          <button
            type="button"
            aria-pressed={study}
            disabled={busy}
            onClick={() => {
              setStudy(true);
              setError(null);
            }}
          >
            {t('条件与多腿演练')}
          </button>
        </div>
      )}
      {kind === 'order' && study ? (
        <OrderStudy
          selectionRevision={selectionRevision}
          client={client}
          scopes={scopes}
          accountId={accountId}
          key={JSON.stringify([accountId, selectionRevision, scopes])}
        />
      ) : (
        <form
          key={
            kind === 'order'
              ? JSON.stringify([
                  kind,
                  accountId,
                  selectionRevision,
                  chatId,
                  scopes.includes('trade'),
                ])
              : `${kind}-${accountId}`
          }
          onSubmit={(event) => {
            void submit(event);
          }}
          className="task-form"
        >
          <h3>{t(labels[kind])}</h3>
          {kind === 'research' && <ResearchFields />}
          {kind === 'valuation' && (
            <>
              <p className="fine-print">
                {t(
                  '自行填写所有估值参数。利率、股息率、波动率使用小数；期限按年。CRR近似美式，BS假设欧式。',
                )}
              </p>
              <div className="form-grid">
                <label>
                  {t('计算目标')}
                  <select
                    name="valuationMode"
                    value={valuationMode}
                    onChange={(event) => setValuationMode(event.target.value)}
                  >
                    <option value="PRICE">{t('理论价与Greeks')}</option>
                    <option value="IV">{t('从报价反推IV')}</option>
                  </select>
                </label>
                <label>
                  {t('模型')}
                  <select name="model">
                    <option value="BLACK_SCHOLES">{t('Black–Scholes（欧式）')}</option>
                    <option value="CRR">{t('CRR（美式）')}</option>
                  </select>
                </label>
                <label>
                  {t('期权方向')}
                  <select name="right">
                    <option value="CALL">Call</option>
                    <option value="PUT">Put</option>
                  </select>
                </label>
                {[
                  ['spot', t('标的价格')],
                  ['strike', t('行权价')],
                  ['timeYears', t('期限 / 年')],
                  ['rate', t('利率 / 小数')],
                  ['dividendYield', t('连续股息率 / 小数')],
                  ['steps', t('CRR步数（CRR时必填）')],
                ].map(
                  ([name, label]) =>
                    name &&
                    label && (
                      <Field
                        key={name}
                        name={name}
                        label={label}
                        type="number"
                        required={name !== 'steps'}
                      />
                    ),
                )}
                {valuationMode === 'IV' ? (
                  [
                    ['targetPrice', t('目标期权报价')],
                    ['minVol', t('IV求解下界 / 小数')],
                    ['maxVol', t('IV求解上界 / 小数')],
                    ['tolerance', t('价格误差容限')],
                    ['maxIterations', t('迭代次数上限')],
                  ].map(
                    ([name, label]) =>
                      name &&
                      label && (
                        <Field key={name} name={name} label={label} type="number" required />
                      ),
                  )
                ) : (
                  <Field name="volatility" label={t('波动率 / 小数')} type="number" required />
                )}
              </div>
            </>
          )}
          {['wheel', 'cc', 'csp', 'reconcile'].includes(kind) && (
            <>
              <div className="form-grid">
                {kind !== 'reconcile' &&
                  (fixedWheelContext ? (
                    <label>
                      {t('标的代码')}
                      <input name="symbol" readOnly value={fixedWheelContext.symbol} />
                    </label>
                  ) : (
                    <Field name="symbol" label={t('标的代码')} required />
                  ))}
                <label>
                  {t('账户ID')}
                  <input
                    name="accountId"
                    defaultValue={accountId}
                    readOnly={!!fixedWheelContext}
                    required={kind === 'reconcile'}
                    placeholder={t('未提供账户时仅分析明确情景')}
                  />
                </label>
                {fixedWheelContext ? (
                  <label>
                    {t('固定快照ID')}
                    <input name="snapshotId" readOnly value={fixedWheelContext.snapshotId} />
                  </label>
                ) : (
                  <Field name="snapshotId" label={t('固定快照ID（可选）')} />
                )}
              </div>
              {kind === 'wheel' && <WheelDeltaFields context={fixedWheelContext} />}
              {kind !== 'reconcile' && fixedWheelContext?.kind !== 'wheel' && (
                <WheelScenarioFields strategy={kind === 'csp' ? 'CSP' : 'CC'} />
              )}
              {kind === 'cc' && (
                <details>
                  <summary>{t('滚动前的买回情景')}</summary>
                  <div className="form-grid">
                    <Field name="obligationId" label={t('已有义务的唯一ID')} />
                    <Field name="closeContracts" label={t('买回张数')} type="number" />
                    <Field name="closeMultiplier" label={t('已核验乘数')} type="number" />
                    <Field name="buybackPrice" label={t('每份买回价格')} />
                    <Field name="closeFees" label={t('买回总费用')} />
                  </div>
                  <p className="fine-print">
                    {t('先从 P 扣除买回费用，再核对新候选覆盖；不提前计入尚未成交的新权利金。')}
                  </p>
                </details>
              )}
            </>
          )}
          {kind === 'strategy' && (
            <>
              <label>
                {t('策略意图')}
                <textarea
                  name="intent"
                  required
                  placeholder={t(
                    '写下你的目标、信号、预算和不希望发生的行为。缺少的条件会继续澄清。',
                  )}
                />
              </label>
              <div className="form-grid">
                <Field name="name" label={t('策略名称')} />
                <Field name="objective" label={t('投资目标')} />
                <Field name="budget" label={t('预算')} type="number" />
                <Field name="currency" label={t('币种')} placeholder="USD" />
                <label>
                  {t('风险偏好')}
                  <select name="riskTolerance">
                    <option value="">{t('未决定')}</option>
                    <option value="CONSERVATIVE">{t('保守')}</option>
                    <option value="MODERATE">{t('适中')}</option>
                    <option value="AGGRESSIVE">{t('进取')}</option>
                  </select>
                </label>
                <Field name="horizonMonths" label={t('期限 / 月')} type="number" />
                <Field name="maxPositionWeight" label={t('单一仓位上限 / 小数')} type="number" />
                <Field
                  name="pauseDrawdown"
                  label={t('回撤暂停线 / 小数（未填不添加）')}
                  type="number"
                />
              </div>
              <label>
                {t('标的权重（每行：代码 小数权重）')}
                <textarea name="weights" placeholder={'AAPL 0.6\nMSFT 0.4'} />
              </label>
              <Field name="excludedSymbols" label={t('排除的标的（空格或逗号分隔）')} />
              <p className="fine-print">
                {t(
                  '权重由你填写或在对话中提出建议；预算、币种、风险和上限缺失时先澄清。 组合金额以0.01预算单位分配，费用与交易数量未计算，不代表持仓已改变。',
                )}
              </p>
              <details>
                <summary>{t('明确入场、退出与时间')}</summary>
                <Field name="entryRule" label={t('入场条件')} />
                <Field name="exitRule" label={t('退出条件')} />
                <Field name="timezone" label={t('IANA时区')} placeholder="America/New_York" />
                <Field
                  name="schedule"
                  label={t('检查及执行时间')}
                  placeholder={t('用你自己的时间要求；不会替换成隐藏默认值')}
                />
              </details>
              <p className="fine-print">
                {t('预览不保存；保存只记录未运行版本，不启动策略或提交订单。')}
              </p>
            </>
          )}
          {kind === 'backtest' && <BacktestFields canSave={canSaveResearch(scopes)} />}
          {kind === 'order' && (
            <>
              <p className="notice">
                {t(
                  '此处只准备 IBKR PAPER 草案；提交必须到收件箱重新核对并点击 Human in the loop。',
                )}
              </p>
              {assetClass === 'STOCK' &&
                scopes.includes('trade') &&
                isIbkrPaperAccountId(accountId) && (
                  <StockSentence accountId={accountId} busy={busy} />
                )}
              <div className="form-grid" key={assetClass}>
                <label>
                  {t('模拟账户')}
                  <input
                    name="accountId"
                    defaultValue={accountId}
                    required
                    pattern={ibkrPaperAccountPattern}
                    placeholder="DU…"
                  />
                </label>
                <Field name="symbol" label={t('标的代码')} required />
                <label>
                  {t('资产')}
                  <select
                    name="assetClass"
                    value={assetClass}
                    onChange={(event) => setAssetClass(event.target.value)}
                  >
                    <option value="STOCK">{t('股票')}</option>
                    <option value="OPTION">{t('期权')}</option>
                  </select>
                </label>
                <label>
                  {t('方向')}
                  <select name="side">
                    <option value="BUY">{t('买入')}</option>
                    <option value="SELL">{t('卖出')}</option>
                  </select>
                </label>
                <label>
                  {t('开平仓')}
                  <select name="positionEffect">
                    <option value="OPEN">{t('开仓')}</option>
                    <option value="CLOSE">{t('平仓')}</option>
                  </select>
                </label>
                <Field name="quantity" label={t('股数 / 合约数')} type="number" required />
                <Field name="limitPrice" label={t('每股 / 每份期权限价')} required />
                <Field name="conid" label={t('已核对IBKR合约ID（可稍后补）')} type="number" />
                <label>
                  {t('币种')}
                  <select name="currency">
                    <option value="USD">USD</option>
                  </select>
                </label>
                <label>
                  {t('有效期')}
                  <select name="timeInForce">
                    <option value="DAY">DAY</option>
                    <option value="GTC">GTC</option>
                  </select>
                </label>
                <label>
                  {t('交易时段')}
                  <select name="session">
                    <option value="REGULAR">{t('REGULAR · 常规时段')}</option>
                  </select>
                </label>
                {assetClass === 'OPTION' && (
                  <>
                    <Field name="expiration" label={t('到期日')} type="date" required />
                    <label>
                      {t('期权方向')}
                      <select name="right">
                        <option value="CALL">Call</option>
                        <option value="PUT">Put</option>
                      </select>
                    </label>
                    <Field name="strike" label={t('行权价')} required />
                    <Field name="multiplier" label={t('已核验合约乘数')} type="number" required />
                  </>
                )}
              </div>
            </>
          )}
          {kind === 'prediction' && <PredictionSelection />}
          <ErrorNotice error={error} />
          <div className="actions">
            <button className="primary" type="submit" disabled={busy}>
              {busy
                ? t('正在核对…')
                : kind === 'strategy'
                  ? t('预览策略')
                  : kind === 'order'
                    ? t('准备未提交草案')
                    : t('运行研究任务')}
            </button>
            {kind === 'strategy' && (
              <>
                <button type="submit" value="save" disabled={busy || !canSaveResearch(scopes)}>
                  {t('保存未运行版本')}
                </button>
                {!canSaveResearch(scopes) && (
                  <p className="fine-print">
                    {t('保存需要开启「私人研究与策略」和「研究写入」。')}
                  </p>
                )}
              </>
            )}
          </div>
        </form>
      )}
    </details>
  );
}
