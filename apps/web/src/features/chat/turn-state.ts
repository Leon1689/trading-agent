import {
  ChatTaskResultSchema,
  ChatTaskUnavailableSchema,
} from '../../../../../packages/contracts/src/chat-task-results.ts';
import type {
  ChatTaskResult,
  ChatTaskUnavailable,
} from '../../../../../packages/contracts/src/chat-task-results.ts';
import { z } from 'zod';
import { ChatCheckpointPayloadSchema } from '../../../../../packages/contracts/src/chat-checkpoint.ts';
import { TRADING_TASK_NAMES } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type {
  ChatJobMetadata,
  ChatStreamEvent,
} from '../../../../../packages/contracts/src/chat-stream.ts';
interface ObservedLifecycle {
  status: ChatJobMetadata['status'];
  failureCode: string | null;
  sequence: number;
}
export interface TurnView {
  historyRecovery: 'NONE' | 'CHECKPOINT' | 'PARTIAL';
  cursor: number;
  text: string;
  toolNames: string[] | null;
  tools: Array<{ name: string; callId: string; status: string }>;
  results: ChatTaskResult[];
  unavailableResults: ChatTaskUnavailable[];
  terminal: boolean;
  lifecycle: ObservedLifecycle | null;
}
export const emptyTurnView = (): TurnView => ({
  historyRecovery: 'NONE',
  cursor: 0,
  text: '',
  toolNames: null,
  tools: [],
  results: [],
  unavailableResults: [],
  terminal: false,
  lifecycle: null,
});
const failureCode = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/);
function lifecycleEvent(event: ChatStreamEvent): ObservedLifecycle | null {
  const base = { sequence: event.sequence, failureCode: null };
  switch (event.type) {
    case 'chat.turn.queued':
      z.object({ status: z.literal('QUEUED') }).parse(event.payload);
      return { ...base, status: 'QUEUED' };
    case 'chat.turn.running':
      z.object({ status: z.literal('RUNNING') }).parse(event.payload);
      return { ...base, status: 'RUNNING' };
    case 'chat.turn.completed':
      return { ...base, status: 'COMPLETED' };
    case 'chat.turn.failed':
    case 'chat.turn.cancelled':
      return {
        ...base,
        status: event.type === 'chat.turn.failed' ? 'FAILED' : 'CANCELLED',
        failureCode: z.object({ code: failureCode }).parse(event.payload).code,
      };
    default:
      return null;
  }
}
const isTerminal = (status: ChatJobMetadata['status']): boolean =>
  status !== 'QUEUED' && status !== 'RUNNING';
export function applyTurnEvent(
  state: TurnView,
  event: ChatStreamEvent,
  chatId: string,
  turnId: string,
): TurnView {
  if (event.chatId !== chatId || event.taskId !== turnId)
    throw new Error('事件不属于当前会话任务。');
  if (event.sequence <= state.cursor) return state;
  if (event.type === 'chat.turn.checkpoint') {
    const { checkpoint } = ChatCheckpointPayloadSchema.parse(event.payload);
    if (checkpoint.throughSequence !== event.sequence)
      throw new Error('恢复快照与事件游标不一致。');
    let restored = emptyTurnView();
    for (const item of checkpoint.events) {
      if (item.requiredScopes.some((scope) => !event.requiredScopes.includes(scope)))
        throw new Error('恢复快照的数据权限不一致。');
      restored = applyTurnEvent(restored, item, chatId, turnId);
    }
    return {
      ...restored,
      cursor: event.sequence,
      historyRecovery: checkpoint.partial ? 'PARTIAL' : 'CHECKPOINT',
    };
  }
  const next = { ...state, cursor: event.sequence };
  const observed = lifecycleEvent(event);
  if (observed) {
    const previous = state.lifecycle;
    if (
      previous &&
      ((isTerminal(previous.status) &&
        (previous.status !== observed.status || previous.failureCode !== observed.failureCode)) ||
        (previous.status === 'RUNNING' && observed.status === 'QUEUED'))
    )
      throw new Error('研究任务事件的状态顺序无效。');
    next.lifecycle = observed;
    next.terminal = isTerminal(observed.status);
  }
  if (event.type === 'chat.turn.delta')
    next.text += z.object({ text: z.string() }).parse(event.payload).text;
  if (event.type === 'chat.message.snapshot')
    next.text = z.object({ text: z.string() }).parse(event.payload).text;
  if (event.type === 'chat.tools.inventory')
    next.toolNames = [
      ...new Set(z.object({ names: z.array(z.string()) }).parse(event.payload).names),
    ];
  if (event.type === 'chat.tool.started' || event.type === 'chat.tool.completed') {
    const tool = z
      .object({ name: z.string(), callId: z.string(), isError: z.boolean().optional() })
      .parse(event.payload);
    next.tools = [
      ...state.tools.filter((item) => item.callId !== tool.callId),
      {
        name: tool.name,
        callId: tool.callId,
        status: event.type === 'chat.tool.started' ? '运行中' : tool.isError ? '失败' : '已完成',
      },
    ].slice(-40);
  }
  if (event.type === 'chat.task.result') {
    const result = ChatTaskResultSchema.parse(event.payload);
    next.results = [...state.results.filter((item) => item.callId !== result.callId), result];
    next.unavailableResults = state.unavailableResults.filter(
      (item) => item.callId !== result.callId,
    );
  }
  if (event.type === 'chat.task.unavailable') {
    const result = ChatTaskUnavailableSchema.parse(event.payload);
    next.unavailableResults = [
      ...state.unavailableResults.filter((item) => item.callId !== result.callId),
      result,
    ];
    next.results = state.results.filter((item) => item.callId !== result.callId);
  }
  return next;
}

/** Display only. Revisions, leases and action inputs remain the authoritative HTTP metadata. */
export function observedTurnDisplay(
  metadata: ChatJobMetadata,
  view: TurnView,
): Pick<ChatJobMetadata, 'status' | 'failureCode'> {
  const observed = view.lifecycle;
  if (
    !observed ||
    observed.sequence <= metadata.lastEventId ||
    isTerminal(metadata.status) ||
    (metadata.status === 'RUNNING' && observed.status === 'QUEUED')
  ) {
    return { status: metadata.status, failureCode: metadata.failureCode };
  }
  return { status: observed.status, failureCode: observed.failureCode };
}
export function observedInventory(names: readonly string[]): {
  trading: string[];
  additional: string[];
} {
  return {
    trading: names.filter((name) => (TRADING_TASK_NAMES as readonly string[]).includes(name)),
    additional: names.filter((name) => !(TRADING_TASK_NAMES as readonly string[]).includes(name)),
  };
}

/** A render may happen before effects reset state; never show results from an old chat or grant set. */
export function visibleTurnView(
  state: { binding: string; value: TurnView },
  binding: string,
): TurnView {
  return state.binding === binding ? state.value : emptyTurnView();
}
