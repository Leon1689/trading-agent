import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskDocument,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import { requireScope, missing, safeDocument } from './common.ts';
import type { TaskState } from './common.ts';
export type TaskValuation = (
  input: TradingTaskInput<'assess_position'>['valuation'],
  state: TaskState,
) => TaskDocument | null;
export function createTaskValuation(
  dependencies: Pick<TradingTaskDependencies, 'calculations'>,
): TaskValuation {
  function valuation(
    input: TradingTaskInput<'assess_position'>['valuation'],
    state: TaskState,
  ): TaskDocument | null {
    if (!input) return null;
    requireScope(state, 'compute');
    if (!dependencies.calculations) {
      missing(state, 'calculation', '确定性计算服务不可用。');
      return null;
    }
    const args = safeDocument(input);
    if (input.targetPrice !== undefined) {
      const required = ['minVol', 'maxVol', 'tolerance', 'maxIterations'] as const;
      const absent = required.filter((key) => input[key] === undefined);
      if (absent.length) {
        absent.forEach((key) => missing(state, `valuation.${key}`, 'IV求解边界必须明确。'));
        return null;
      }
      return safeDocument(dependencies.calculations.iv(args));
    }
    if (input.volatility === undefined) {
      missing(state, 'valuation.volatility', '请提供波动率，或提供完整IV求解输入。');
      return null;
    }
    return safeDocument(dependencies.calculations.price(args));
  }
  return valuation;
}
