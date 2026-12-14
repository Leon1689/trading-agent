import { ConfirmedTextSchema, ConstraintHistorySchema } from '../../contracts/src/chat-context.ts';
import type { ResearchConstraint } from '../../domain/src/chat-context.ts';
import { grantedPrivateHistory } from '../../domain/src/chat-turn.ts';
import type {
  ChatTurnRecord,
  ChatTurnInput,
  ChatTurnDependencies,
} from '../../domain/src/chat-turn.ts';

export function requireHistoryScopes(
  initial: Pick<ChatTurnRecord, 'historyScopes' | 'messages'>,
  scopes: string[],
  fail: ChatTurnDependencies['fail'],
): string[] {
  const historyScopes = grantedPrivateHistory(initial);
  const missingScopes = historyScopes.filter((scope) => !scopes.includes(scope));
  if (missingScopes.length > 0) {
    throw fail(
      'HISTORY_SCOPE_REQUIRED',
      '此会话历史可能包含之前获准的私人数据。请重新选择所需历史范围，或新建空会话；本次尚未发送模型，历史未删除。',
      403,
      {
        requiredScopes: historyScopes,
        missingScopes,
      },
    );
  }
  return historyScopes;
}
/** Rebuild from the retained branch of user turns. Neither a model summary nor a tool result can pin anything. */
export function turnConstraints(
  chat: { revision: number; messages: unknown; boundAccountId?: unknown },
  input: Omit<ChatTurnInput, 'id'>,
  scopes: string[],
  fail: ChatTurnDependencies['fail'],
): ResearchConstraint | undefined {
  const selection = input.selection ?? { revision: 0, accountId: null };
  const result = ConstraintHistorySchema.safeParse(chat.messages);
  if (!result.success)
    throw fail('CHAT_CONTEXT_INVALID', '已存会话约束或账户信息无效，请保留原记录并新建会话。', 409);
  const users = result.data.filter((row) => row.role === 'user');
  if (
    (chat.boundAccountId ?? null) !== selection.accountId ||
    users.some((m) => (m.selection?.accountId ?? null) !== selection.accountId)
  )
    throw fail('CHAT_ACCOUNT_CHANGED', '原会话属于另一账户范围。请切回原范围或新建会话。', 409);
  let pinned: ResearchConstraint | undefined;
  for (const [index, row] of users.entries()) {
    if (!row.constraint) continue;
    if (row.constraint === 'RELEASE' && !pinned?.text)
      throw fail('CHAT_CONTEXT_INVALID', '已存约束变更顺序无效。', 409);
    pinned = {
      text: row.constraint === 'PIN' ? row.content : null,
      userTurn: index + 1,
      selection,
      scopes,
    };
  }
  if (
    (input.constraint !== undefined ||
      pinned !== undefined ||
      input.expectedChatRevision !== undefined) &&
    input.expectedChatRevision !== chat.revision
  )
    throw fail('CHAT_CONTEXT_STALE', '请刷新会话，核对最新研究约束后再发送。', 409);
  if (input.constraint === 'PIN' && !ConfirmedTextSchema.safeParse(input.message).success)
    throw fail('CHAT_CONSTRAINT_INVALID', '仅可固定不超过 1400 字符的研究文字。', 400);
  if (input.constraint === 'PIN' && input.attachments?.length)
    throw fail('CHAT_CONSTRAINT_INVALID', '请将需要保留的内容写成纯文字，单独发送。', 400);
  if (input.constraint === 'RELEASE' && !pinned?.text)
    throw fail('CHAT_CONTEXT_STALE', '未找到可以解除的研究约束。', 409);
  if (!input.constraint) return pinned;
  return {
    text: input.constraint === 'PIN' ? input.message : null,
    userTurn: users.length + 1,
    selection,
    scopes,
  };
}
