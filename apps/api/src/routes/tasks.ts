import { AccountSelectionSchema } from '../../../../packages/contracts/src/account-selection.ts';
import { bindChatAccount, requireChatHistory } from './chat-context.ts';
import type { ChatApiPort } from '../ports.ts';
import type { Hono } from 'hono';
import { TaskInvocationSchema } from '../../../../packages/contracts/src/api.ts';
import {
  TASK_CONTRACTS,
  TRADING_TASK_NAMES,
} from '../../../../packages/contracts/src/trading-tasks.ts';
import { ApiFailure, parseInput, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { TaskApiPort } from '../ports.ts';

export function registerTaskRoutes(
  app: Hono<ApiEnv>,
  tasks: TaskApiPort,
  chats: ChatApiPort,
  requestBytes: number,
): void {
  for (const name of TRADING_TASK_NAMES) {
    // Register ten concrete paths; no caller-controlled operation or arbitrary tool name.
    app.post(`/api/tasks/${name}`, async (context) => {
      const start = bindChatAccount(context);
      const input = await readJson(
        context,
        TaskInvocationSchema.extend({ selection: AccountSelectionSchema.optional() }),
        requestBytes,
      );
      const readOptions = name === 'research_market' && input.input.ibkrOptions !== undefined;
      if (readOptions !== !!input.selection)
        throw new ApiFailure('VALIDATION_FAILED', '期权资料须核对本次选择的账户。', 400);
      const optionRead = readOptions ? bindChatAccount(context, input.selection) : undefined;
      const contract = TASK_CONTRACTS[name];
      const bound =
        optionRead ??
        (input.chatId || name === 'design_strategy' || name === 'draft_order' ? start : undefined);
      const human = bound?.human ?? context.get('human');
      human.signal.throwIfAborted();
      if (input.chatId) {
        requireChatHistory(await chats.get(input.chatId, human), human.selectedAccountId);
        human.signal.throwIfAborted();
      }
      const value = await tasks[name](parseInput<unknown>(contract.inputSchema, input.input), {
        traceId: context.get('traceId'),
        allowedScopes: input.allowedScopes,
        ...(name === 'design_strategy'
          ? {
              reviewSession: human.humanSessionId,
              reviewSelectionRevision: bound?.selection.revision,
            }
          : {}),
        signal: human.signal,
        ...(bound && human.selectedAccountId ? { selectedAccountId: human.selectedAccountId } : {}),
        ...(input.chatId ? { chatId: input.chatId } : {}),
      });
      human.signal.throwIfAborted();
      const result = contract.outputSchema.safeParse(value);
      if (
        !result.success ||
        result.data.task !== name ||
        (result.data.diagnostics && result.data.diagnostics.traceId !== context.get('traceId'))
      ) {
        throw new ApiFailure('INVALID_RESPONSE', 'The task returned an invalid result.', 502);
      }
      return success(context, result.data);
    });
  }
}
