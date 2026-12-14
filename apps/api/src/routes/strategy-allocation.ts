import {
  AllocationFundingInputSchema,
  AllocationFundingReviewSchema,
} from '../../../../packages/contracts/src/allocation-funding.ts';
import { scopeParameter } from '../../../../packages/contracts/src/http-parameters.ts';
import type { Hono } from 'hono';
import {
  AllocationDraftInputSchema,
  AllocationDraftResultSchema,
  AllocationListSchema,
  AllocationMutationSchema,
  AllocationPlanSchema,
  AllocationReadSchema,
  AllocationReportSchema,
  AllocationSaveSchema,
  AllocationSnapshotInputSchema,
} from '../../../../packages/contracts/src/strategy-allocation.ts';
import type { ApiEnv } from '../http.ts';
import { ApiFailure, parseInput, readJson, success } from '../http.ts';
import type { StrategyAllocationApiPort } from '../ports.ts';
export function registerStrategyAllocationRoutes(
  app: Hono<ApiEnv>,
  port: StrategyAllocationApiPort,
  bytes: number,
): void {
  app.get('/api/strategy-allocations', async (context) => {
    const query = new URL(context.req.url).searchParams;
    if (
      [...query.keys()].some((key) => key !== 'allowedScopes') ||
      query.getAll('allowedScopes').length > 1
    )
      throw new ApiFailure('VALIDATION_FAILED', '资金计划查询参数无效。');
    const input = parseInput(AllocationReadSchema, {
      allowedScopes: parseInput(scopeParameter, query.get('allowedScopes') ?? ''),
    });
    return success(
      context,
      AllocationListSchema.parse(await port.list(input, context.get('human'))),
    );
  });
  app.post('/api/strategy-allocations', async (context) =>
    success(
      context,
      AllocationPlanSchema.parse(
        await port.save(await readJson(context, AllocationSaveSchema, bytes), context.get('human')),
      ),
    ),
  );
  app.post('/api/strategy-allocations/snapshot', async (context) =>
    success(
      context,
      AllocationPlanSchema.parse(
        await port.snapshot(
          await readJson(context, AllocationSnapshotInputSchema, bytes),
          context.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/strategy-allocations/pause', async (context) =>
    success(
      context,
      AllocationPlanSchema.parse(
        await port.pause(
          await readJson(context, AllocationMutationSchema, bytes),
          context.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/strategy-allocations/resume', async (context) =>
    success(
      context,
      AllocationPlanSchema.parse(
        await port.resume(
          await readJson(context, AllocationMutationSchema, bytes),
          context.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/strategy-allocations/run', async (context) =>
    success(
      context,
      AllocationReportSchema.parse(
        await port.run(
          await readJson(context, AllocationMutationSchema, bytes),
          context.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/strategy-allocations/funding', async (context) => {
    const input = await readJson(context, AllocationFundingInputSchema, bytes);
    const selection = context.get('session').accountSelection;
    const binding = selection.binding();
    const check = (): void => {
      selection.requireCurrent(binding.selection, input.accountId);
      if (!binding.selection.accountId || binding.selection.revision !== input.selectionRevision)
        throw new ApiFailure('ACCOUNT_SELECTION_CHANGED', '请重新选择计划账户。', 409);
    };
    check();
    const human = context.get('human');
    const signal = AbortSignal.any([human.signal, binding.signal]);
    const result = AllocationFundingReviewSchema.parse(
      await port.funding(input, { ...human, signal }),
    );
    check();
    signal.throwIfAborted();
    if (
      result.accountId !== input.accountId ||
      result.selectionRevision !== input.selectionRevision ||
      result.planId !== input.id ||
      result.planRevision !== input.expectedRevision ||
      result.reportId !== input.reportId ||
      result.symbol !== input.symbol ||
      (input.snapshotId && result.snapshotId !== input.snapshotId) ||
      (input.record && result.draftId !== input.record.draftId)
    )
      throw new ApiFailure('ACCOUNT_MISMATCH', '复核结果与当前账户和计划不一致。', 502);
    return success(context, result);
  });
  app.post('/api/strategy-allocations/draft', async (context) =>
    success(
      context,
      AllocationDraftResultSchema.parse(
        await port.draft(
          await readJson(context, AllocationDraftInputSchema, bytes),
          context.get('human'),
        ),
      ),
    ),
  );
}
