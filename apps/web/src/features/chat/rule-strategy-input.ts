import { UiInputError } from '../../shared/input-error.ts';
import {
  RulePlanDraftSchema,
  STRATEGY_TEMPLATE_IDS,
} from '../../../../../packages/contracts/src/strategy-rules.ts';
import { TASK_CONTRACTS } from '../../../../../packages/contracts/src/trading-tasks.ts';
const value = (form: FormData, key: string): string => String(form.get(key) ?? '').trim();
const required = (form: FormData, key: string): string => {
  const result = value(form, key);
  if (!result) throw new UiInputError('请明确 {field}，不会代入投资参数。', { field: key });
  return result;
};
const number = (form: FormData, key: string): number => {
  const parsed = Number(required(form, key));
  if (!Number.isFinite(parsed)) throw new UiInputError('{field} 需要有限数字。', { field: key });
  return parsed;
};
const nullable = (form: FormData, key: string): number | null =>
  required(form, key) === 'NONE' ? null : number(form, key);
export function buildRuleStrategyInput(
  form: FormData,
  templateId: (typeof STRATEGY_TEMPLATE_IDS)[number],
  save: boolean,
): unknown {
  const accepted = form.get('accepted') === 'on';
  if (save && !accepted) throw new UiInputError('保存前请逐项核对并明确接受所显示的规则参数。');
  const plan: Record<string, unknown> = {
    templateId,
    symbol: required(form, 'symbol').toUpperCase(),
    tradeSymbol: required(form, 'tradeSymbol').toUpperCase(),
    direction: required(form, 'direction'),
    positionNotional: number(form, 'positionNotional'),
    maxPositionNotional: number(form, 'maxPositionNotional'),
    schedule: {
      calendar: required(form, 'calendar'),
      timezone: required(form, 'timezone'),
      frequency: required(form, 'frequency'),
      ...(required(form, 'frequency') === 'WEEKLY' ? { weekday: number(form, 'weekday') } : {}),
      signalAt: 'SESSION_CLOSE',
      executeAt: required(form, 'executeAt'),
    },
    risk: {
      takeProfitFraction: nullable(form, 'takeProfitFraction'),
      stopLossFraction: nullable(form, 'stopLossFraction'),
      exitAt: required(form, 'exitAt'),
      intrabarPolicy:
        required(form, 'intrabarPolicy') === 'NONE' ? null : value(form, 'intrabarPolicy'),
      maxHoldingSessions: nullable(form, 'maxHoldingSessions'),
      pauseDrawdownFraction: nullable(form, 'pauseDrawdownFraction'),
      pauseAction: required(form, 'pauseAction'),
      resume: required(form, 'resume'),
      earningsExclusionSessions: number(form, 'earningsExclusionSessions'),
    },
    missingData: required(form, 'missingData'),
  };
  if (
    ['FOUNDER_POSITIVE', 'POLITICIAN_POLICY', 'CEO_BUYBACK', 'INVESTOR_ENDORSEMENT'].includes(
      templateId,
    )
  )
    plan.actor = required(form, 'actor');
  if (templateId === 'POLITICIAN_POLICY') plan.topic = required(form, 'topic');
  if (templateId === 'EARNINGS_BEAT')
    plan.minimumSurpriseFraction = number(form, 'minimumSurpriseFraction');
  if (['BREAKOUT_HIGH', 'INVERSE_SMA_BREAKDOWN'].includes(templateId))
    plan.lookbackSessions = number(form, 'lookbackSessions');
  if (templateId === 'RSI_RECOVERY') {
    plan.rsiPeriod = number(form, 'rsiPeriod');
    plan.rsiThreshold = number(form, 'rsiThreshold');
  }
  if (templateId === 'STAGED_DIP') {
    plan.dropFractions = required(form, 'dropFractions')
      .split(',')
      .map((item) => {
        if (!item.trim()) throw new UiInputError('分批跌幅不能留空。');
        return Number(item.trim());
      });
    plan.dipReference = required(form, 'dipReference');
    plan.dipReset = required(form, 'dipReset');
  }
  if (plan.direction === 'SHORT')
    plan.short = {
      annualBorrowRate: number(form, 'annualBorrowRate'),
      initialMarginFraction: number(form, 'initialMarginFraction'),
      maintenanceMarginFraction: number(form, 'maintenanceMarginFraction'),
    };
  const parsedPlan = RulePlanDraftSchema.safeParse(plan);
  if (!parsedPlan.success) throw new UiInputError('请核对规则、日历与风险参数的类型和范围。');
  const answers = {
    name: required(form, 'name'),
    objective: required(form, 'objective'),
    budget: number(form, 'budget'),
    currency: required(form, 'currency').toUpperCase(),
    riskTolerance: required(form, 'riskTolerance'),
    horizonMonths: number(form, 'horizonMonths'),
    maxPositionWeight: number(form, 'maxPositionWeight'),
    rulePlan: parsedPlan.data,
  };
  const parsedInput = TASK_CONTRACTS.design_strategy.inputSchema.safeParse({
    intent: required(form, 'intent'),
    answers,
    previewOnly: !save,
    parameterSources: Object.fromEntries(
      Object.keys(answers).map((key) => [key, accepted ? 'USER' : 'PROPOSED']),
    ),
  });
  if (!parsedInput.success) throw new UiInputError('请核对策略目标、预算、币种与研究期限。');
  return parsedInput.data;
}
