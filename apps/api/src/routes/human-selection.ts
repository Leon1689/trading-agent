import type { Context } from 'hono';
import type { ApiEnv } from '../http.ts';
import { ApiFailure } from '../http.ts';
import type { HumanRequestContext } from '../ports.ts';
type Binding = { accountId: string; selectionRevision: number };
export function bindHumanSelection(
  ctx: Context<ApiEnv>,
  input: Binding,
): { human: HumanRequestContext; check(result: Binding): void } {
  if (new URL(ctx.req.url).search)
    throw new ApiFailure('VALIDATION_FAILED', '账户确认不接受查询参数。', 400);
  const selection = ctx.get('session').accountSelection;
  const bound = selection.binding();
  const actor = ctx.get('human');
  const signal = AbortSignal.any([bound.signal, actor.signal]);
  const check = (result: Binding): void => {
    selection.requireCurrent(bound.selection, input.accountId);
    if (
      bound.selection.accountId !== input.accountId ||
      input.selectionRevision !== bound.selection.revision
    )
      throw new ApiFailure('ACCOUNT_SELECTION_CHANGED', '请先选中对应账户。', 409);
    signal.throwIfAborted();
    if (
      result.accountId !== input.accountId ||
      result.selectionRevision !== input.selectionRevision
    )
      throw new ApiFailure('ACCOUNT_MISMATCH', '返回账户与当前选择不符。', 502);
  };
  check(input);
  return { human: { ...actor, selectedAccountId: input.accountId, signal }, check };
}
