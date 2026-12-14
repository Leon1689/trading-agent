import { StrategyParameterSources } from './StrategyParameterSources.tsx';
import { DisplayInstant } from './DisplayInstant.tsx';
import { taskNotice } from './task-notices.ts';
import type { MessageKey } from './messages.ts';
import { useI18n } from './i18n.tsx';
import { TaskDiagnostics } from './TaskDiagnostics.tsx';
import { AccountWheelFacts } from './WheelDelta.tsx';
import { WheelDecisionEvidence } from './WheelDecisionEvidence.tsx';
import { TaskReportExport } from './TaskReportExport.tsx';
import type { WheelResearchContext } from '../features/positions/WheelHoldingsBrief.tsx';
import { PortfolioBacktestDetails } from '../features/chat/research/PortfolioBacktestDetails.tsx';
import { RuleBacktestDetails } from '../features/chat/research/RuleBacktestDetails.tsx';
import { ResearchAllocationCard } from '../features/chat/research/ResearchAllocationCard.tsx';
import { ResearchStrategyDraft } from '../features/chat/research/ResearchStrategyDraft.tsx';
import { ResearchOriginView } from '../features/chat/research/ResearchOriginView.tsx';
import { CspCashCoverage } from '../features/chat/CspCashCoverage.tsx';
import { OptionMetricsView } from '../features/chat/research/OptionMetricsView.tsx';
import { PortfolioBriefResult } from '../features/positions/PortfolioBriefResult.tsx';
import type { ApiClient } from './api.ts';
import { OrderTurnResult, orderTurnTitle } from '../features/chat/OrderTurnResult.tsx';
import { PredictionResearch } from '../features/chat/research/PredictionResearch.tsx';
import { NumberGrid, Valuation } from './valuation.tsx';
import { ResearchResult } from '../features/chat/research/ResearchResult.tsx';
import { chartNumber } from './chart-data.ts';
import { SeriesChart } from './SeriesChart.tsx';
import { StrategyRuleSummary } from './StrategyRuleSummary.tsx';
import type { ReactNode } from 'react';
import type { TaskResult } from '../../../../packages/contracts/src/trading-tasks.ts';
import { localizedDisplay, document, documents } from './models.ts';
import { EmptyState, Status } from './ui.tsx';

const titles: Record<TaskResult['task'], MessageKey> = {
  research_market: '市场与资料研究',
  assess_position: '持仓与期权评估',
  suggest_cc_roll: '备兑滚动比较',
  suggest_csp: '现金担保 Put',
  design_strategy: '策略方案',
  backtest_strategy: '历史回测',
  draft_order: '待核对订单草案',
  reconcile_account: '账户核对',
  research_prediction: '预测事件研究',
  prepare_portfolio_brief: '持仓简报',
};

function WheelSummary({
  value,
  showPosition = true,
}: {
  value: unknown;
  showPosition?: boolean;
}): ReactNode {
  const t = useI18n();
  const data = document(value);
  if (!Object.keys(data).length)
    return <p className="muted">{t('尚无足够数据建立 Wheel 结论。')}</p>;
  return (
    <section className="result-section">
      <h4>
        {t('Wheel 约束 ·')}
        {localizedDisplay(data.decision, t)}
      </h4>
      <NumberGrid
        value={data.position}
        fields={
          showPosition
            ? [
                ['nominalCost', t('N · 名义成本')],
                ['netPremium', t('P · 已确认净权利金')],
                ['shares', t('Q · 已确认股数')],
                ['actualCostPerShare', t('C · 个人策略成本/股')],
                ['availableShares', t('可用覆盖股数')],
                ['reservedShares', t('已占用股数')],
              ]
            : [
                ['availableShares', t('可用覆盖股数')],
                ['reservedShares', t('已占用股数')],
              ]
        }
      />
      {data.strategy === 'CSP' ? (
        <CspCashCoverage value={data.cashCoverage} />
      ) : (
        <NumberGrid
          value={data.cashCoverage}
          fields={[
            ['cash', t('现金')],
            ['assignmentDemand', t('指派义务')],
            ['buffer', t('现金缓冲')],
            ['fees', t('预计费用')],
            ['remaining', t('覆盖后余额')],
          ]}
        />
      )}
      <p className="fine-print">
        {t('个人成本 C 与券商税务成本不同。拟收权利金不提前计入 P；分析通过也不构成交易授权。')}
      </p>
      <WheelDecisionEvidence value={data} />
    </section>
  );
}

function ResultBody({
  result,
  hidden = false,
  client,
  onWheelResearch,
}: {
  result: TaskResult;
  hidden?: boolean;
  client?: ApiClient;
  onWheelResearch?: (context: WheelResearchContext) => void;
}): ReactNode {
  const t = useI18n();
  if (hidden && result.task !== 'prepare_portfolio_brief')
    return (
      <EmptyState title={t('结果已隐藏')}>{t('恢复显示后可查看完整研究、情景与金额。')}</EmptyState>
    );
  if (!result.data)
    return (
      <EmptyState title={t('暂时无法形成完整结果')}>
        {t('请根据下面的缺项补充输入或权限。')}
      </EmptyState>
    );
  const data = document(result.data);
  switch (result.task) {
    case 'research_market':
      return <ResearchResult data={data} />;
    case 'assess_position':
      return (
        <>
          <h4>
            {localizedDisplay(data.symbol, t)} · {localizedDisplay(data.accountId, t)}
          </h4>
          <AccountWheelFacts value={data.accountWheel} />
          {!data.accountId && data.wheel != null && <p>{t('显式情景，未读取绑定账户')}</p>}
          <WheelSummary value={data.wheel} showPosition={data.accountWheel == null} />
          <Valuation value={data.valuation} />
        </>
      );
    case 'suggest_cc_roll':
    case 'suggest_csp':
      return (
        <>
          <h4>{localizedDisplay(data.symbol, t)}</h4>
          <AccountWheelFacts value={data.accountWheel} />
          {!data.accountId && data.analysis != null && <p>{t('显式情景，未读取绑定账户')}</p>}
          {data.roll && <p>{t('买回后假设，未记入账本')}</p>}
          <WheelSummary
            value={data.analysis}
            showPosition={data.accountWheel == null || data.roll != null}
          />
          {data.optionChain != null && <OptionMetricsView value={data.optionChain} />}
          {data.roll && (
            <NumberGrid
              value={data.roll}
              fields={[
                ['buybackCostIncludingFees', t('买回含费用')],
                ['premiumBefore', t('买回前 P')],
                ['premiumAfterBuyback', t('买回后 P')],
              ]}
            />
          )}
          <ul>
            {Array.isArray(data.alternatives) &&
              data.alternatives.map((item, index) => (
                <li key={index}>{localizedDisplay(item, t)}</li>
              ))}
          </ul>
        </>
      );
    case 'design_strategy': {
      const strategy = document(data.strategy);
      const fields = document(strategy.fields);
      return (
        <>
          <h4>{localizedDisplay(fields.name, t)}</h4>
          <p>{localizedDisplay(data.intent, t)}</p>
          <ResearchOriginView value={fields.researchOrigin} />
          <StrategyParameterSources value={strategy} />
          {data.researchAllocation != null && (
            <ResearchAllocationCard
              value={data.researchAllocation}
              sources={strategy.parameterSources}
            />
          )}
          <NumberGrid
            value={fields}
            fields={[
              ['budget', t('预算')],
              ['currency', t('币种')],
              ['horizonMonths', t('期限/月')],
              ['maxPositionWeight', t('单一仓位上限')],
              ...(fields.rulePlan ? [] : [['pauseDrawdown', t('回撤暂停线')] as [string, string]]),
            ]}
          />
          <p>
            {t('投资目标：')}
            {localizedDisplay(fields.objective, t)}
            {t('· 风险偏好：')}
            {localizedDisplay(fields.riskTolerance, t)}
          </p>
          {Array.isArray(fields.excludedSymbols) && (
            <p>
              {t('明确排除：')}
              {fields.excludedSymbols.map((symbol) => localizedDisplay(symbol, t)).join('、') ||
                t('无')}
            </p>
          )}
          <p>
            {t('状态：')}
            {strategy.persisted ? t('已保存版本') : t('仅预览')}
            {t('· 本次保存未运行')}
            {typeof strategy.version === 'number' &&
              t(' · 策略版本 {version}', { version: strategy.version })}
          </p>
          {typeof strategy.id === 'string' && (
            <p>
              {t('固定版本：')}
              {strategy.id}
            </p>
          )}
          <p>{t('这是本次任务的版本快照；最新运行状态请在策略列表或资料库的监控区查看。')}</p>
          {fields.rulePlan ? (
            <StrategyRuleSummary value={fields.rulePlan} />
          ) : (
            <p>
              {t('入场：')}
              {localizedDisplay(fields.entryRule, t)}
              <br />
              {t('退出：')}
              {localizedDisplay(fields.exitRule, t)}
            </p>
          )}
          {Array.isArray(data.violations) && data.violations.length > 0 && (
            <ul aria-label={t('策略约束冲突')}>
              {data.violations.map((violation, index) => (
                <li key={index}>{localizedDisplay(violation, t)}</li>
              ))}
            </ul>
          )}
          <ul>
            {documents(data.questions).map((item) => (
              <li key={String(item.field)}>{localizedDisplay(item.question, t)}</li>
            ))}
          </ul>
        </>
      );
    }
    case 'backtest_strategy': {
      const backtest = document(data.result);
      return (
        <>
          <p>
            {data.executed === true ? t('历史回测已执行') : t('尚未执行回测')} ·{' '}
            {localizedDisplay(data.dataAuthority, t)}
          </p>
          <NumberGrid
            value={backtest.metrics}
            fields={[
              ['initialCapital', t('初始资金')],
              ['finalValue', t('期末权益')],
              ['totalReturn', t('总收益率')],
              ['cagr', t('年化收益率')],
              ['maxDrawdown', t('最大回撤')],
              ['sharpe', 'Sharpe'],
            ]}
          />
          <EquityCurve
            value={backtest.equityCurve}
            field={backtest.mode === 'HISTORICAL_RULE_REPLAY' ? 'value' : 'equity'}
          />
          {backtest.mode === 'HISTORICAL_RULE_REPLAY' && (
            <>
              {Array.isArray(backtest.benchmarkCurve) && backtest.benchmarkCurve.length > 0 && (
                <section aria-label={t('基准权益曲线')}>
                  <h4>{t('基准权益')}</h4>
                  <EquityCurve value={backtest.benchmarkCurve} field="value" />
                </section>
              )}
              <RuleBacktestDetails value={backtest} requested={data.requested} />
            </>
          )}
          {document(backtest.assumptions).seriesKind === 'ADJUSTED_TOTAL_RETURN' && (
            <PortfolioBacktestDetails
              value={backtest}
              requested={data.requested}
              authority={localizedDisplay(data.dataAuthority, t)}
            />
          )}
          <p className="fine-print">
            {t('历史模拟结果，不保证收益。区间、费用和数据口径见导出记录。')}
          </p>
        </>
      );
    }
    case 'draft_order':
      return <OrderTurnResult data={result.data} />;
    case 'reconcile_account':
      return (
        <>
          <h4>
            {t('账户')}
            {localizedDisplay(data.accountId, t)}
          </h4>
          <p>
            {t('已核对持仓条目')}
            {documents(data.positions).length}
            {t('· 成交条目')} {documents(data.executions).length}
          </p>
          <p className="notice">{t('核对结果需要人工复核；没有自动修改账本或确认账户映射。')}</p>
        </>
      );
    case 'research_prediction':
      return <PredictionResearch data={data} client={client} />;
    case 'prepare_portfolio_brief':
      return <PortfolioBriefResult data={data} hidden={hidden} onWheelResearch={onWheelResearch} />;
  }
}

export function TaskCard({
  result,
  hidden = false,
  client,
  scopes,
  onWheelResearch,
}: {
  result: TaskResult;
  hidden?: boolean;
  client?: ApiClient;
  scopes?: readonly string[];
  onWheelResearch?: (context: WheelResearchContext) => void;
}): ReactNode {
  const t = useI18n();
  return (
    <article className="task-card">
      <header>
        <div>
          <span className="eyebrow">
            {t('任务结果 ·')}
            <DisplayInstant value={result.generatedAt} />
          </span>
          <h3>
            {t(
              result.task === 'draft_order'
                ? orderTurnTitle(result.data, hidden)
                : titles[result.task],
            )}
          </h3>
        </div>
        {result.task === 'draft_order' && result.status === 'COMPLETE' ? (
          <span className="status status-complete">{t('任务已完成')}</span>
        ) : (
          <Status value={result.status} />
        )}
      </header>
      {!hidden && <TaskDiagnostics result={result} />}
      <ResultBody
        result={result}
        hidden={hidden}
        client={client}
        onWheelResearch={onWheelResearch}
      />
      {hidden && (
        <p className="notice">
          {t('金额及可能包含账户信息的说明已隐藏。恢复显示后可核对完整依据与缺项。')}
        </p>
      )}
      {!hidden && result.missing.length > 0 && (
        <div className="notice">
          <strong>{t('仍需补充')}</strong>
          <ul>
            {result.missing.map((item, index) => (
              <li key={index}>
                {taskNotice(item.reason, t)} <small>{item.field}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!hidden && result.warnings.length > 0 && (
        <ul className="reasons">
          {result.warnings.map((warning, index) => (
            <li key={index}>{taskNotice(warning, t)}</li>
          ))}
        </ul>
      )}
      {!hidden && result.sources.length > 0 && (
        <details>
          <summary>
            {t('依据与数据时点（')}
            {result.sources.length}）
          </summary>
          <ul>
            {result.sources.map((source, index) => (
              <li key={index}>
                {source.label} · {source.source ?? t('来源未知')} · {source.asOf ?? t('时点未知')}
              </li>
            ))}
          </ul>
        </details>
      )}
      {!hidden && client && scopes && (
        <ResearchStrategyDraft
          key={`${result.taskId}:${[...scopes].sort().join(',')}`}
          result={result}
          client={client}
          scopes={scopes}
        />
      )}
      <footer className="task-card-footer">
        <span>
          {t(
            result.task === 'draft_order'
              ? !hidden && result.data?.activity === 'STATUS'
                ? '本次查询未提交订单'
                : '本次任务未提交订单'
              : '未发送订单',
          )}
          {result.effects.length ? ` · ${result.effects.join(' / ')}` : ''}
        </span>
        <TaskReportExport
          key={`${result.taskId}:${result.generatedAt}:${hidden}:${[...(scopes ?? [])].sort().join(',')}`}
          result={result}
          hidden={hidden}
        />
      </footer>
    </article>
  );
}
export function EquityCurve({
  value,
  field = 'equity',
}: {
  value: unknown;
  field?: 'equity' | 'value';
}): ReactNode {
  const t = useI18n();
  const rows = documents(value)
    .filter((row) => typeof row.date === 'string')
    .map((row) => ({
      x: String(row.date),
      values: { equity: chartNumber(row[field]), cash: chartNumber(row.cash) },
    }));
  return (
    <SeriesChart
      title={t('历史回测权益曲线')}
      rows={rows}
      columns={[
        { key: 'equity', label: t('权益'), unit: t('输入资金单位') },
        { key: 'cash', label: t('现金'), unit: t('输入资金单位') },
      ]}
      note={t('历史模拟，不代表未来收益；沿用输入资金单位，未提供的现金保持未知，不猜测币种。')}
    />
  );
}
