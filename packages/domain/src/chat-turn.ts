import type { ResearchConstraint, Selection, ConstraintAction } from './chat-context.ts';
import type { ResearchMemoryContext } from './research-memory.ts';
import type {
  Preferences,
  ConversationBody,
  ConversationMessage,
  ConversationRecord,
  PublicConversation,
} from './personal-workspace.ts';

export const chatScopes = [
  'market',
  'compute',
  'predict',
  'portfolio',
  'files',
  'ledger',
  'broker',
  'localRead',
  'localWrite',
  'shell',
  'resources',
  'trade',
  'researchWrite',
] as const;
export const privateChatScopes = [
  'broker',
  'ledger',
  'files',
  'portfolio',
  'localRead',
  'localWrite',
  'shell',
  'resources',
  'trade',
] as const;
export interface ChatAttachmentInput {
  name: string;
  mimeType: string;
  dataBase64: string;
}
export interface ImportedChatAttachment extends ChatAttachmentInput {
  id: string;
  revision: number;
  [metadata: string]: unknown;
}
export interface ChatTurnInput {
  selection?: Selection;
  constraint?: ConstraintAction;
  expectedChatRevision?: number;
  memoryRevision?: number;
  id: string;
  message: string;
  allowedScopes?: string[];
  attachments?: ChatAttachmentInput[];
}
export interface NativeTurnMetadata {
  promptAppended?: boolean;
  promptUserEntryId?: string | null;
  [metadata: string]: unknown;
}
export interface ChatTurnRecord extends ConversationRecord {
  deleted?: boolean;
  historyScopes?: string[];
  runId?: string;
  nativeSession?: NativeTurnMetadata | null;
}
export interface TurnOutput {
  answer: string;
  messages: unknown[];
  nativeSession?: NativeTurnMetadata | null;
  usage?: unknown;
}
export interface TurnRecovery {
  messages?: unknown[];
  nativeSession?: NativeTurnMetadata | null;
}
export interface ModelTurnInput {
  strategyDialogue?: { previous?: string };
  selectedAccountId?: string;
  researchConstraint?: ResearchConstraint;
  responseLanguage?: Preferences['language'];
  /** Trusted invocation correlation; never parsed from a user message or model tool input. */
  traceId: string;
  runId: string;
  memoryContext?: ResearchMemoryContext;
  chatId: string;
  scopes: string[];
  messages: unknown[];
  message: string;
  attachments: ImportedChatAttachment[];
  signal?: AbortSignal;
  assertCurrent(): void;
  onEvent(event: unknown): void;
}
export interface ChatTurnObserver {
  readonly traceId?: string;
  assertCurrent(): void;
  onEvent(event: unknown): void;
}
export interface ChatTurnDependencies {
  responseLanguage?: () => Preferences['language'];
  memory?: { forTurn(revision: number): ResearchMemoryContext };
  records: {
    require(id: string): ChatTurnRecord;
    save(id: string, value: ConversationBody, revision: number): ChatTurnRecord;
  };
  active: { has(id: string): boolean; add(id: string): void; delete(id: string): void };
  runner: { run(input: ModelTurnInput): Promise<TurnOutput> };
  attachments: { import(input: ChatAttachmentInput): ImportedChatAttachment };
  audit: {
    append(input: {
      operation: 'pi.event';
      chatId: string;
      runId: string;
      traceId: string;
      event: unknown;
    }): void;
  };
  settings: { enabled: boolean; supportsImages: boolean; timeoutMs: number };
  now(): number;
  newId(): string;
  fail(code: string, message: string, status?: number, details?: Record<string, unknown>): Error;
  failure(error: unknown): { code: string; message: string; details?: unknown };
  recovery(error: unknown): TurnRecovery;
}

export function bindNativeUser(
  messages: ConversationMessage[],
  metadata?: NativeTurnMetadata | null,
): ConversationMessage[] {
  if (!metadata?.promptAppended || !metadata.promptUserEntryId) return messages;
  const lastUser = messages.findLastIndex((message) => message.role === 'user');
  return messages.map((message, index) =>
    index === lastUser ? { ...message, nativeUserEntryId: metadata.promptUserEntryId } : message,
  );
}

export function grantedPrivateHistory(
  record: Pick<ChatTurnRecord, 'historyScopes' | 'messages'>,
): string[] {
  const pastScopes = record.messages.flatMap((message) =>
    Array.isArray(message.allowedScopes)
      ? message.allowedScopes.filter((scope): scope is string => typeof scope === 'string')
      : [],
  );
  const privateScopes: readonly string[] = privateChatScopes;
  return [
    ...new Set(
      [...(record.historyScopes ?? []), ...pastScopes].filter((scope) =>
        privateScopes.includes(scope),
      ),
    ),
  ].sort();
}

export function publicChat(record: ChatTurnRecord): PublicConversation {
  const { piMessages: _messages, events: _events, ...view } = record;
  return view;
}
