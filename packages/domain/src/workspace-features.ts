import type { RequestCorrelation, RunDiagnostics } from './run-diagnostics.ts';
import type { ChatTurnRecord } from './chat-turn.ts';
import type { ConversationBody } from './personal-workspace.ts';
import type { FileImportInput, FileRecord } from './files.ts';
import type { ResearchComparison } from './research.ts';

export interface WorkspaceChat extends ChatTurnRecord {}
export interface ChatSearchInput {
  selectedAccountId?: string | null;
  query?: string;
  includeArchived?: boolean;
  includeDeleted?: boolean;
  limit?: number;
  offset?: number;
}
export interface ChatSearchResult {
  items: WorkspaceChat[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}
export interface ChatForkInput {
  id: string;
  revision: number;
  messageIndex: number;
  replacement: string;
  title?: string;
}
export interface ShareBody {
  title: string;
  content: string;
  sourceType: 'chat' | 'file';
  sourceId: string;
  expiresAt: string;
  revoked: boolean;
  mode: 'LOCAL_LINK_SNAPSHOT';
  [metadata: string]: unknown;
}
export interface ShareRecord extends ShareBody {
  id: string;
  revision: number;
}
export interface BriefInput {
  name: string;
  symbols: string[];
  intervalMs: number;
  enabled: boolean;
}
export interface BriefBody extends BriefInput {
  diagnostics?: RunDiagnostics;
  nextRunAt: number;
  lastRunAt: string | null;
  lastError: { code: string; message: string } | null;
  delivery: 'LOCAL_REPORT_AND_INBOX';
  schedulerRunning: boolean;
  [metadata: string]: unknown;
}
export interface BriefRecord extends BriefBody {
  id: string;
  revision: number;
}
export interface ProfileRecord {
  id: string;
  revision: number;
  displayName: string;
  bio: string;
  mode: 'LOCAL_SINGLE_USER';
  [metadata: string]: unknown;
}
export interface WorkspaceFeaturePorts {
  chats: {
    require(id: string): WorkspaceChat;
    search(input: ChatSearchInput): ChatSearchResult;
    save(id: string, value: ConversationBody, revision: number): WorkspaceChat;
  };
  shares: {
    get(id: string): ShareRecord | null;
    require(id: string): ShareRecord;
    list(limit: number): ShareRecord[];
    save(id: string, value: ShareBody, revision: number): ShareRecord;
  };
  briefs: {
    require(id: string): BriefRecord;
    list(limit: number): BriefRecord[];
    save(id: string, value: BriefBody, revision: number): BriefRecord;
  };
  profile: {
    get(): ProfileRecord | null;
    save(
      value: { displayName: string; bio: string; mode: 'LOCAL_SINGLE_USER' },
      revision: number,
    ): ProfileRecord;
  };
  files: { require(id: string): FileRecord; import(input: FileImportInput): FileRecord };
  notifications: { create(value: Record<string, unknown>): Record<string, unknown> };
  sessions: {
    fork?: (input: {
      sourceChatId: string;
      targetChatId: string;
      userEntryId: string;
    }) => Promise<unknown>;
    describe?: (id: string) => unknown;
    export?: (id: string) => Promise<string>;
  };
  researchBrief(
    input: { symbols: string[] },
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchComparison>;
  audit(event: {
    operation: 'brief.run';
    briefId: string;
    diagnostics: RunDiagnostics;
    status: 'STARTED' | 'OK' | 'FAILED' | 'ABORTED' | 'DISCARDED';
    code?: string;
    fileId?: string;
  }): void;
  transaction<T>(work: () => T): T;
  now(): number;
  newId(): string;
  newShareToken(): string;
  digestToken(token: string): string;
  textBytes(text: string): number;
  fail(code: string, message: string, status?: number): Error;
  failureCode(error: unknown): string;
  limits: {
    listLimit: number;
    textFileBytes: number;
    minIntervalMs: number;
    schedulerEnabled: boolean;
  };
}
