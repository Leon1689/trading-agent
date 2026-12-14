import { TASK_INPUT_SCHEMAS } from '../../contracts/src/trading-tasks.ts';
import type { TradingTaskName } from '../../contracts/src/trading-tasks.ts';
import type { TradingTaskDependencies } from '../../domain/src/trading-task-ports.ts';
import type { TaskRunner } from './tasks/common.ts';
export { TradingTaskError } from './tasks/common.ts';
import { createTaskAccountReader } from './tasks/account-reader.ts';
import { createWheelTasks } from './tasks/wheel.ts';
import { createMarketResearchTask } from './tasks/market-research.ts';
import { createStrategyTask } from './tasks/strategy.ts';
import { createBacktestTask } from './tasks/backtest.ts';
import { createOrderDraftTask } from './tasks/order-draft.ts';
import { createReconciliationTask } from './tasks/reconciliation.ts';
import { createPredictionTask } from './tasks/prediction.ts';
import { createPortfolioBriefTask } from './tasks/portfolio-brief.ts';
import { createTaskValuation } from './tasks/valuation.ts';
import { createTaskWrapper } from './tasks/wrapper.ts';

/** Explicit composition of ten task use cases; each receives only its domain ports. */
export function createTradingTasks(
  dependencies: TradingTaskDependencies,
): Record<TradingTaskName, TaskRunner> {
  const valuation = createTaskValuation({ calculations: dependencies.calculations });
  const accountReader = createTaskAccountReader({
    accounts: dependencies.accounts,
    ledger: dependencies.ledger,
  });
  const { assessPosition, suggestCcRoll, suggestCsp } = createWheelTasks(
    { now: dependencies.now, calculations: dependencies.calculations, market: dependencies.market },
    accountReader,
    valuation,
  );
  const { researchMarket } = createMarketResearchTask(
    {
      now: dependencies.now,
      market: dependencies.market,
      documents: dependencies.documents,
      calculations: dependencies.calculations,
    },
    valuation,
  );
  const { designStrategy } = createStrategyTask({ strategies: dependencies.strategies });
  const { backtestStrategy } = createBacktestTask({
    strategies: dependencies.strategies,
    calculations: dependencies.calculations,
    market: dependencies.market,
    backtests: dependencies.backtests,
    now: dependencies.now,
  });
  const { draftOrder } = createOrderDraftTask({ orders: dependencies.orders });
  const { reconcileAccount } = createReconciliationTask(
    { ledger: dependencies.ledger },
    accountReader,
  );
  const { researchPrediction } = createPredictionTask({ prediction: dependencies.prediction });
  const { preparePortfolioBrief } = createPortfolioBriefTask(
    { market: dependencies.market, ledger: dependencies.ledger, now: dependencies.now },
    accountReader,
  );
  const { wrap } = createTaskWrapper({ now: dependencies.now, createId: dependencies.createId });
  return {
    research_market: wrap('research_market', TASK_INPUT_SCHEMAS.research_market, researchMarket),
    assess_position: wrap('assess_position', TASK_INPUT_SCHEMAS.assess_position, assessPosition),
    suggest_cc_roll: wrap('suggest_cc_roll', TASK_INPUT_SCHEMAS.suggest_cc_roll, suggestCcRoll),
    suggest_csp: wrap('suggest_csp', TASK_INPUT_SCHEMAS.suggest_csp, suggestCsp),
    design_strategy: wrap('design_strategy', TASK_INPUT_SCHEMAS.design_strategy, designStrategy),
    backtest_strategy: wrap(
      'backtest_strategy',
      TASK_INPUT_SCHEMAS.backtest_strategy,
      backtestStrategy,
    ),
    draft_order: wrap('draft_order', TASK_INPUT_SCHEMAS.draft_order, draftOrder),
    reconcile_account: wrap(
      'reconcile_account',
      TASK_INPUT_SCHEMAS.reconcile_account,
      reconcileAccount,
    ),
    research_prediction: wrap(
      'research_prediction',
      TASK_INPUT_SCHEMAS.research_prediction,
      researchPrediction,
    ),
    prepare_portfolio_brief: wrap(
      'prepare_portfolio_brief',
      TASK_INPUT_SCHEMAS.prepare_portfolio_brief,
      preparePortfolioBrief,
    ),
  };
}
