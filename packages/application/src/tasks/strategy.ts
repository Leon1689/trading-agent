import { clarification, reviewBrief, strategySources } from './strategy-clarification.ts';
import { allocateResearchBudget } from '../../../domain/src/research-allocation.ts';
import { ResearchAllocationSchema } from '../../../contracts/src/research-allocation.ts';
import { TASK_INPUT_SCHEMAS } from '../../../contracts/src/trading-tasks.ts';
import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskDocument,
  TaskStrategyVersion,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import { CompiledRuleSchema, RulePlanDraftSchema } from '../../../contracts/src/strategy-rules.ts';
import { compileStrategyRule } from '../../../domain/src/strategy-rules.ts';
import {
  TradingTaskError,
  isDocument,
  toJson,
  safeDocument,
  missing,
  requireScope,
  checkpoint,
} from './common.ts';
import type { TaskState, TaskHandler } from './common.ts';

export function createStrategyTask(dependencies: Pick<TradingTaskDependencies, 'strategies'>): {
  designStrategy: TaskHandler<'design_strategy'>;
} {
  async function designStrategy(
    input: TradingTaskInput<'design_strategy'>,
    state: TaskState,
  ): Promise<TaskDocument> {
    if (!input.previewOnly) requireScope(state, 'researchWrite');
    const brief = clarification(input, state.context);
    let prior: TaskStrategyVersion | null = null;
    if (input.strategyId) {
      if (!dependencies.strategies) {
        missing(state, 'strategy', '策略仓储未配置。');
        state.status = 'BLOCKED';
      } else prior = await dependencies.strategies.getVersion(input.strategyId, state.context);
      if (!prior) throw new TradingTaskError('STRATEGY_NOT_FOUND', '未找到指定策略版本。', 404);
      for (const scope of prior.requiredScopes) requireScope(state, scope);
      if (input.expectedVersion !== prior.version)
        throw new TradingTaskError('VERSION_CONFLICT', '策略版本已变化，请读取当前版本。', 409);
    }
    const priorFields = { ...prior?.fields };
    delete priorFields.compiledRule;
    // An explicit direction change must not carry dormant borrowing terms from the old short.
    if (input.answers.rulePlan?.direction === 'LONG' && isDocument(priorFields.rulePlan)) {
      priorFields.rulePlan = { ...priorFields.rulePlan };
      delete priorFields.rulePlan.short;
    }
    const answers = TASK_INPUT_SCHEMAS.design_strategy.parse({
      intent: input.intent,
      answers: {
        ...priorFields,
        ...brief?.raw.fields,
        ...input.answers,
        ...(input.answers.rulePlan &&
        isDocument(priorFields.rulePlan) &&
        (!input.answers.rulePlan.templateId ||
          input.answers.rulePlan.templateId === priorFields.rulePlan.templateId)
          ? { rulePlan: { ...priorFields.rulePlan, ...input.answers.rulePlan } }
          : {}),
      },
    }).answers;
    const fields = safeDocument(answers);
    const required = [
      'name',
      'objective',
      'budget',
      'currency',
      'riskTolerance',
      'horizonMonths',
      'maxPositionWeight',
      ...(fields.rulePlan ? [] : ['weights']),
      ...(fields.researchOrigin ? ['timezone', 'schedule'] : fields.schedule ? ['timezone'] : []),
    ];
    const parameterLabels: Record<string, string> = {
      name: '策略名称',
      objective: '投资目标',
      budget: '预算金额',
      currency: '预算币种',
      riskTolerance: '风险偏好',
      horizonMonths: '研究期限（月）',
      maxPositionWeight: '单一仓位上限',
      weights: '标的与权重',
      timezone: '时区',
      schedule: '检查与交易时点',
    };
    const questions = required
      .filter((key) => fields[key] === undefined)
      .map((field) => ({
        field,
        question: `请明确${parameterLabels[field] ?? field}；不会代入默认投资参数。`,
      }));
    questions.forEach((item) => missing(state, `strategy.${item.field}`, item.question));
    const violations: string[] = [];
    if (fields.researchOrigin) {
      state.warnings.push(
        '研究来源与观点按引用快照保留，尚未独立核验；来源文字、结算条件和个人假设不构成可执行信号或下单授权。',
      );
      if (typeof fields.timezone === 'string') {
        try {
          new Intl.DateTimeFormat('en', { timeZone: fields.timezone });
        } catch {
          violations.push('INVALID_STRATEGY_TIMEZONE');
        }
      }
      if (!fields.rulePlan) {
        const question = {
          field: 'rulePlan',
          question: '请将研究条件进一步映射到可验证的规则模板；当前仅为未运行的研究草案。',
        };
        questions.push(question);
        missing(state, 'strategy.rulePlan', question.question);
      }
    }

    const allocation = isDocument(fields.weights) ? fields.weights : null;
    if (allocation) {
      const entries = Object.entries(allocation);
      if (
        !entries.length ||
        entries.length > 30 ||
        Math.abs(
          entries.reduce(
            (total, [, value]) => total + (typeof value === 'number' ? value : NaN),
            0,
          ) - 1,
        ) > 1e-9
      )
        violations.push('WEIGHTS_MUST_SUM_TO_ONE');
      for (const [ticker, weight] of entries) {
        if (typeof weight !== 'number' || weight <= 0 || weight > 1)
          violations.push(`${ticker}:INVALID_WEIGHT`);
        if (
          typeof weight === 'number' &&
          typeof fields.maxPositionWeight === 'number' &&
          weight > fields.maxPositionWeight
        )
          violations.push(`${ticker}:WEIGHT_LIMIT`);
        if (Array.isArray(fields.excludedSymbols) && fields.excludedSymbols.includes(ticker))
          violations.push(`${ticker}:EXCLUDED_SYMBOL`);
      }
    }
    const researchAllocation = fields.rulePlan
      ? null
      : ResearchAllocationSchema.parse(allocateResearchBudget(answers));
    if (researchAllocation?.status === 'NEEDS_INPUT') {
      for (const issue of researchAllocation.issues) {
        if (questions.some((question) => question.field === issue.field)) continue;
        questions.push({ field: issue.field, question: issue.message });
        missing(state, `strategy.${issue.field}`, issue.message);
      }
    }
    const { sources: parameterSources, origins: parameterOrigins } = strategySources(
      input,
      state.context,
      prior,
      fields,
      brief,
    );
    if (fields.rulePlan) {
      const plan = RulePlanDraftSchema.parse(fields.rulePlan);
      const planAccepted = Object.keys(fields)
        .filter((key) => key !== 'researchOrigin')
        .every((key) => parameterSources[key] === 'USER');
      const compiled = compileStrategyRule(
        plan,
        planAccepted,
        typeof fields.budget === 'number' ? fields.budget : undefined,
        typeof fields.maxPositionWeight === 'number' ? fields.maxPositionWeight : undefined,
      );
      for (const field of compiled.missing) {
        const question = {
          field: `rulePlan.${field}`,
          question:
            field === 'acceptance'
              ? '请明确接受规则计划中的所有具体参数；模板示例和模型提议尚未生效。'
              : `请明确规则参数${field}；不会偷偷代入模板默认。`,
        };
        questions.push(question);
        missing(state, `strategy.${question.field}`, question.question);
      }
      violations.push(...compiled.violations);
      if (fields.entryRule || fields.exitRule)
        violations.push('FREE_TEXT_RULE_REQUIRES_STRUCTURED_TRANSLATION');
      if (fields.weights) violations.push('RULE_AND_ALLOCATION_REQUIRE_SEPARATE_STRATEGIES');
      if (
        Array.isArray(fields.excludedSymbols) &&
        (fields.excludedSymbols.includes(plan.symbol ?? '') ||
          fields.excludedSymbols.includes(plan.tradeSymbol ?? ''))
      )
        violations.push('RULE_USES_EXCLUDED_SYMBOL');
      fields.compiledRule =
        compiled.rule && !violations.length
          ? toJson(CompiledRuleSchema.parse(compiled.rule))
          : null;
    }
    const requiredScopes = [
      ...new Set([
        'portfolio',
        ...(prior?.requiredScopes ?? []),
        ...state.context.allowedScopes.filter((scope) =>
          [
            'broker',
            'ledger',
            'files',
            'trade',
            'localRead',
            'localWrite',
            'shell',
            'resources',
          ].includes(scope),
        ),
      ]),
    ];
    if (brief?.raw.issues.length) {
      const question = {
        field: 'clarification',
        question: '请修改未识别、歧义或冲突的语句。保留原句供核对。',
      };
      questions.push(question);
      missing(state, 'strategy.clarification', question.question);
    }
    const review = brief
      ? await reviewBrief(
          brief,
          !questions.length && !violations.length,
          state.context,
          input,
          fields,
          parameterSources,
        )
      : null;
    const pending = Object.keys(fields).some(
      (k) => k !== 'researchOrigin' && k !== 'compiledRule' && parameterSources[k] !== 'USER',
    );
    if (!questions.length && !violations.length && pending) {
      state.warnings.push('提议尚未接受。分配结果只供核对，不能以本版本启动、配置资金或回测。');
      if (brief || !input.previewOnly || state.context.fromModel) {
        const question = {
          field: 'acceptance',
          question: '请本人逐项核对并接受参数及列出的缺省项。',
        };
        questions.push(question);
        missing(state, 'strategy.acceptance', question.question);
      }
    }
    const status = questions.length || violations.length || pending ? 'NEEDS_INPUT' : 'READY';
    let strategy: TaskDocument = safeDocument({
      id: prior?.id ?? null,
      strategyId: prior?.strategyId ?? null,
      version: prior?.version ?? null,
      fields,
      parameterSources,
      parameterOrigins,
      ...(review ? { review } : {}),
      requiredScopes,
      status,
      running: false,
      persisted: false,
    });
    if (!input.previewOnly) {
      if (!dependencies.strategies) {
        missing(state, 'strategy.save', '策略仓储未配置。');
        state.status = 'BLOCKED';
      } else {
        checkpoint(state.context);
        const saved = await dependencies.strategies.saveVersion(
          {
            strategyId: prior?.strategyId ?? input.strategyId,
            expectedVersion: input.expectedVersion,
            fields,
            parameterSources,
            parameterOrigins,
            requiredScopes,
            status,
            running: false,
          },
          state.context,
        );
        strategy = safeDocument({ ...saved, ...(review ? { review } : {}), persisted: true });
        state.effects.push('SAVED_STRATEGY');
      }
    }
    if (questions.length || violations.length) state.status = 'NEEDS_INPUT';
    state.nextActions.push(
      input.previewOnly
        ? '核对参数后显式保存；预览没有创建持久策略。'
        : '已保存未运行策略；任何交易仍需独立UI人工确认。',
    );
    return {
      intent: input.intent,
      previewOnly: input.previewOnly,
      strategy,
      researchAllocation: researchAllocation ? toJson(researchAllocation) : null,
      questions,
      violations,
    };
  }
  return { designStrategy };
}
