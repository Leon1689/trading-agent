import { accountIdSchema } from '../../../../packages/contracts/src/account-id.ts';
import { ConstraintHistorySchema } from '../../../../packages/contracts/src/chat-context.ts';
import { z } from 'zod';
import type { Context } from 'hono';
import type { HumanRequestContext } from '../ports.ts';
import type { ApiEnv } from '../http.ts';
import type { AccountSelection } from '../../../../packages/contracts/src/account-selection.ts';
import { ApiFailure } from '../http.ts';

/** Validate what this tab saw, then use only the authenticated session snapshot. */
export function bindChatAccount(
  c: Context<ApiEnv>,
  expected?: AccountSelection,
): { selection: AccountSelection; human: HumanRequestContext } {
  const { selection, signal } = c.get('session').accountSelection.binding();
  if (
    expected &&
    (selection.revision !== expected.revision || selection.accountId !== expected.accountId)
  )
    throw new ApiFailure('ACCOUNT_SELECTION_CHANGED', '所选账户已变化，请核对后再发送。', 409);
  const human = c.get('human');
  return {
    selection,
    human: {
      ...human,
      selectedAccountId: selection.accountId ?? undefined,
      selectionSignal: signal,
      signal: AbortSignal.any([signal, human.signal]),
    },
  };
}
export function requireChatHistory(value: unknown, account: string | undefined): unknown {
  const history = z
    .object({
      boundAccountId: accountIdSchema.nullable().optional(),
      messages: ConstraintHistorySchema,
    })
    .safeParse(value);
  if (
    history.success &&
    ((history.data.boundAccountId ?? undefined) !== account ||
      history.data.messages.some(
        (row) => row.role === 'user' && (row.selection?.accountId ?? undefined) !== account,
      ))
  )
    throw new ApiFailure(
      'CHAT_ACCOUNT_CHANGED',
      '账户范围和原会话不同。请切回原范围或新建会话。',
      409,
    );
  if (!history.success) throw new ApiFailure('INVALID_RESPONSE', '无法核对会话历史。', 502);
  return value;
}
