import type { Hono } from 'hono';
import {
  ExecutionBudgetListSchema,
  ExecutionBudgetSaveSchema,
  SavedExecutionBudgetSchema,
} from '../../../../packages/contracts/src/execution-budget.ts';
import type { ApiEnv } from '../http.ts';
import {
  ProtectionReportSchema,
  ProtectionRequestSchema,
} from '../../../../packages/contracts/src/execution-protection.ts';
import { ApiFailure, readJson, success } from '../http.ts';
import type { ExecutionBudgetApiPort } from '../ports.ts';
export function registerExecutionBudgetRoutes(
  app: Hono<ApiEnv>,
  port: ExecutionBudgetApiPort,
  requestBytes: number,
): void {
  app.post('/api/execution-budgets/check', async (context) => {
    if (new URL(context.req.url).search)
      throw new ApiFailure('VALIDATION_FAILED', '账户复核不接受地址参数。', 400);
    const input = await readJson(context, ProtectionRequestSchema, requestBytes);
    const selection = context.get('session').accountSelection;
    const bound = selection.binding();
    const human = context.get('human');
    const signal = AbortSignal.any([human.signal, bound.signal]);
    const check = (): void => {
      selection.requireCurrent(bound.selection, input.accountId);
      if (!bound.selection.accountId || bound.selection.revision !== input.selectionRevision)
        throw new ApiFailure('ACCOUNT_SELECTION_CHANGED', '请先选择要复核的账户。', 409);
      signal.throwIfAborted();
    };
    check();
    const result = ProtectionReportSchema.parse(await port.review(input, { ...human, signal }));
    check();
    if (
      result.accountId !== input.accountId ||
      result.policyRevision !== input.revision ||
      result.selectionRevision !== input.selectionRevision
    )
      throw new ApiFailure('ACCOUNT_MISMATCH', '账户保护结果与当前选择不一致。', 502);
    return success(context, result);
  });
  app.get('/api/execution-budgets', async (context) =>
    success(context, ExecutionBudgetListSchema.parse(await port.list(context.get('human')))),
  );
  app.put('/api/execution-budgets', async (context) => {
    const input = await readJson(context, ExecutionBudgetSaveSchema, requestBytes);
    return success(
      context,
      SavedExecutionBudgetSchema.parse(await port.save(input, context.get('human'))),
    );
  });
}
