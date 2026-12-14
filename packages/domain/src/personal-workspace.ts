export interface ConversationMessage {
  role: string;
  content: string;
  [metadata: string]: unknown;
}

export interface ConversationRecord {
  boundAccountId?: string | null;
  id: string;
  revision: number;
  title: string;
  pinned: boolean;
  archived: boolean;
  messages: ConversationMessage[];
  piMessages: unknown[];
  events: unknown[];
  status: 'IDLE' | 'RUNNING' | 'FAILED';
  runExpiresAt?: number;
  [metadata: string]: unknown;
}

export interface ConversationBody {
  title: string;
  pinned: boolean;
  archived: boolean;
  messages: ConversationMessage[];
  piMessages: unknown[];
  events: unknown[];
  status: ConversationRecord['status'];
  [metadata: string]: unknown;
}

export type PublicConversation = Omit<ConversationRecord, 'piMessages' | 'events'>;
export interface ConversationQuery {
  selectedAccountId?: string | null;
  query?: string;
  includeArchived?: boolean;
  limit?: number;
  offset?: number;
}
export interface ConversationRepository {
  require(id: string): ConversationRecord;
  save(id: string, data: ConversationBody, revision: number): ConversationRecord;
  search(input: ConversationQuery): ConversationRecord[];
}
export interface NotificationRecord {
  id: string;
  revision: number;
  read: boolean;
  requiredScopes?: string[];
  [metadata: string]: unknown;
}
export interface InboxRepository {
  list(input: { limit: number; offset: number }): NotificationRecord[];
  require(id: string): NotificationRecord;
  save(id: string, value: NotificationRecord, revision: number): NotificationRecord;
}
export interface Preferences {
  id: string;
  revision: number;
  language: 'zh' | 'zh-TW' | 'en';
  timezone: string;
  [metadata: string]: unknown;
}
export interface PreferencesRepository {
  get(): Preferences | null;
  save(
    input: { language: Preferences['language']; timezone: string },
    revision: number,
  ): Preferences;
}
export type WorkspaceErrorFactory = (code: string, message: string, status?: number) => Error;
