import type { ConversationMessage } from './personal-workspace.ts';
import type { ChatTurnInput, ChatTurnObserver } from './chat-turn.ts';
import type { BusinessEvent, BusinessEventType } from './events.ts';

export type ChatJobStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
// Permission to create research is never required to read an existing transcript.
// The immutable originalScopes still governs execution of the queued command.
export function chatReadScopes(job: Pick<ChatJobRecord, 'originalScopes'>): string[] {
  return job.originalScopes.filter((scope) => scope !== 'researchWrite');
}
export interface ChatJobInput extends Omit<ChatTurnInput, 'id'> {
  requestId: string;
}
export interface ChatJobContext {
  selectionSignal?: AbortSignal;
  selectedAccountId?: string;
  humanSessionId: string;
  traceId: string;
  allowedScopes?: readonly string[];
  signal?: AbortSignal;
}
export interface ChatJobRecord {
  selectedAccountId?: string;
  id: string;
  revision: number;
  chatId: string;
  requestId: string;
  ownerSessionHash: string;
  inputHash: string;
  status: ChatJobStatus;
  originalScopes: string[];
  correlationId: string;
  createdAt: string;
  leaseUntil: number;
  lastEventId: number;
  failureCode: string | null;
  checkpoint?: ChatJobCheckpoint;
}
export interface ChatJobCheckpoint {
  throughSequence: number;
  baseSequence: number;
  eventCount: number;
  createdAt: string;
  partial: boolean;
  events: BusinessEvent[];
}
export interface PublicChatJob {
  traceId?: string;
  revision: number;
  turnId: string;
  chatId: string;
  status: ChatJobStatus;
  lastEventId: number;
  leaseUntil: number;
  failureCode: string | null;
}
export type ChatJobEvent = BusinessEvent;
export type ChatJobEventType = Extract<BusinessEventType, `chat.${string}`>;
export interface ChatJobHistoryInput {
  chatId: string;
  limit: number;
  before?: { createdAt: string; turnId: string };
}
export interface ChatJobPorts {
  jobs: {
    get(id: string): ChatJobRecord | null;
    require(id: string): ChatJobRecord;
    save(id: string, body: Omit<ChatJobRecord, 'id' | 'revision'>, revision: number): ChatJobRecord;
    activeForChat(chatId: string): ChatJobRecord | null;
    latestForChat(chatId: string): ChatJobRecord | null;
    historyForChat(input: ChatJobHistoryInput): ChatJobRecord[];
  };
  events: {
    countSince(chatId: string, taskId: string, after: number): number;
    append(
      job: ChatJobRecord,
      type: ChatJobEventType,
      payload: Record<string, unknown>,
    ): ChatJobEvent;
    read(input: {
      after: number;
      chatId: string;
      taskId: string;
      limit: number;
      allowedScopes: readonly string[];
    }): ChatJobEvent[];
  };
  conversations: {
    require(id: string): {
      messages: ConversationMessage[];
      historyScopes?: string[];
      boundAccountId?: string | null;
      id: string;
      revision: number;
      status: string;
      runExpiresAt?: number;
      deleted?: boolean;
      archived: boolean;
    };
    recover(input: { id: string; revision: number }): unknown;
  };
  run(
    input: ChatTurnInput,
    signal: AbortSignal,
    observer: ChatTurnObserver,
  ): Promise<{ revision: number; messages: Array<{ role: string; content: string }> }>;
  worker: {
    start(id: string, work: (signal: AbortSignal) => Promise<void>, timeoutMs: number): void;
    cancel(id: string): void;
    active(id: string): boolean;
    stop(): Promise<void> | null;
  };
  audit: {
    recovered(input: {
      turnId: string;
      previousSessionHash: string;
      nextSessionHash: string;
    }): void;
  };
  transaction<T>(work: () => T): T;
  sessionHash(value: string): string;
  now(): number;
  requestKey(sessionId: string, chatId: string, requestId: string): string;
  inputHash(input: unknown): string;
  failureCode(error: unknown): string;
  fail(code: string, message: string, status?: number): Error;
  settings: { timeoutMs: number; enabled: boolean };
}
export const isTerminalChatJob = (status: ChatJobStatus): boolean =>
  ['COMPLETED', 'FAILED', 'CANCELLED'].includes(status);
export const publicChatJob = (record: ChatJobRecord, includeTrace = false): PublicChatJob => ({
  ...(includeTrace ? { traceId: record.correlationId } : {}),
  revision: record.revision,
  turnId: record.id,
  chatId: record.chatId,
  status: record.status,
  lastEventId: record.lastEventId,
  leaseUntil: record.leaseUntil,
  failureCode: record.failureCode,
});

/** Only user-visible assistant text and tool names cross the live event boundary. */
export function projectChatEvent(
  raw: unknown,
): { type: ChatJobEventType; payload: Record<string, unknown> } | null {
  if (!raw || typeof raw !== 'object' || !('type' in raw)) return null;
  const event = raw as Record<string, unknown>;
  if (
    event.type === 'tool_inventory' &&
    Array.isArray(event.names) &&
    event.names.every((name) => typeof name === 'string')
  )
    return { type: 'chat.tools.inventory', payload: { names: event.names } };
  if (event.type === 'tool_execution_start' || event.type === 'tool_execution_end') {
    if (typeof event.toolName !== 'string' || typeof event.toolCallId !== 'string') return null;
    return {
      type: event.type === 'tool_execution_start' ? 'chat.tool.started' : 'chat.tool.completed',
      payload: {
        name: event.toolName,
        callId: event.toolCallId,
        ...(event.type === 'tool_execution_end' ? { isError: event.isError === true } : {}),
      },
    };
  }
  if (
    event.type === 'message_update' &&
    event.assistantMessageEvent &&
    typeof event.assistantMessageEvent === 'object'
  ) {
    const update = event.assistantMessageEvent as Record<string, unknown>;
    if (update.type === 'text_delta' && typeof update.delta === 'string')
      return { type: 'chat.turn.delta', payload: { text: update.delta } };
  }
  return null;
}
