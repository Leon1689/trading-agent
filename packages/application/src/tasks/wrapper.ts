import { DiagnosticIdSchema } from '../../../contracts/src/task-diagnostics.ts';
import { requestedDiagnosticAccounts, requestedTaskAccounts } from './diagnostics.ts';
import {
  TASK_CONTRACTS,
  TaskResultSchema,
  TaskSourceSchema,
} from '../../../contracts/src/trading-tasks.ts';
import type { TaskResult, TradingTaskName } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskContext,
  TaskDocument,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import { TradingTaskError, missing, requireScope, errorCode, checkpoint } from './common.ts';
import type { TaskState, TaskRunner } from './common.ts';

export function createTaskWrapper(
  dependencies: Pick<TradingTaskDependencies, 'now' | 'createId'>,
): { wrap: TaskWrapper } {
  function wrap<Input>(
    name: TradingTaskName,
    schema: TaskInputParser<Input>,
    handler: (input: Input, state: TaskState) => Promise<TaskDocument>,
  ): TaskRunner {
    return async (input: unknown, context: TaskContext): Promise<TaskResult> => {
      const taskId = DiagnosticIdSchema.parse(context.taskId ?? dependencies.createId());
      const traceId = DiagnosticIdSchema.parse(context.traceId ?? taskId);
      const taskContext = { ...context, taskId, traceId };
      const state: TaskState = {
        context: taskContext,
        diagnostics: { traceId, accounts: [] },
        missing: [],
        sources: [],
        warnings: [],
        effects: [],
        nextActions: [],
        status: 'COMPLETE',
      };
      let data: TaskDocument | null = null;
      try {
        checkpoint(context);
        const parsed = schema.safeParse(input);
        if (!parsed.success) {
          for (const issue of parsed.error.issues)
            missing(
              state,
              issue.path.map(String).join('.') || 'input',
              'INVALID_INPUT：字段缺失、格式无效或存在不允许的字段。',
            );
          state.status = 'BLOCKED';
        } else {
          for (const scope of TASK_CONTRACTS[name].requiredScopes) requireScope(state, scope);
          if (
            context.selectedAccountId &&
            requestedTaskAccounts(parsed.data).some((id) => id !== context.selectedAccountId)
          )
            throw new TradingTaskError('ACCOUNT_MISMATCH', '任务账户与本轮所选账户不一致。', 403);
          state.diagnostics.accounts = requestedDiagnosticAccounts(
            parsed.data,
            context.allowedScopes,
          );
          data = await handler(parsed.data, state);
        }
      } catch (error) {
        if (context.signal?.aborted) throw error;
        missing(
          state,
          errorCode(error),
          error instanceof TradingTaskError
            ? error.message
            : '任务未完成；未暴露服务原始错误或凭据。',
        );
        state.status = 'BLOCKED';
      }
      const sources = state.sources.flatMap((item) => {
        const parsed = TaskSourceSchema.safeParse(item);
        if (parsed.success) return [parsed.data];
        missing(state, 'source', '来源标识或日期无效，本次无法核实。');
        return [];
      });
      if (state.status === 'COMPLETE' && state.missing.length)
        state.status = data ? 'PARTIAL' : 'NEEDS_INPUT';
      const result = {
        task: name,
        taskId,
        diagnostics: state.diagnostics,
        generatedAt: new Date(dependencies.now()).toISOString(),
        status: state.status,
        data,
        sources,
        missing: state.missing,
        warnings: state.warnings,
        nextActions: state.nextActions,
        effects: [...new Set(state.effects)],
        submitted: false,
      };
      const validated = TaskResultSchema.safeParse(result);
      if (validated.success) return validated.data;
      return TaskResultSchema.parse({
        ...result,
        status: 'BLOCKED',
        data: null,
        missing: [
          ...state.missing,
          { field: 'INVALID_RESULT', reason: '下游结果未通过边界校验；已停止输出未经验证的数据。' },
        ],
      });
    };
  }
  return { wrap };
}

interface TaskInputParser<Input> {
  safeParse(
    value: unknown,
  ):
    | { success: true; data: Input }
    | { success: false; error: { issues: readonly { path: readonly PropertyKey[] }[] } };
}
interface TaskWrapper {
  <Input>(
    name: TradingTaskName,
    schema: TaskInputParser<Input>,
    handler: (input: Input, state: TaskState) => Promise<TaskDocument>,
  ): TaskRunner;
}
