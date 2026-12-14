import type {
  ConversationQuery,
  ConversationRecord,
  ConversationRepository,
  InboxRepository,
  NotificationRecord,
  Preferences,
  PreferencesRepository,
  PublicConversation,
  WorkspaceErrorFactory,
} from '../../domain/src/personal-workspace.ts';

function publicConversation(record: ConversationRecord): PublicConversation {
  const { piMessages: _piMessages, events: _events, ...result } = record;
  return result;
}

/** Pi owns native transcripts; this service only maintains their UI projection and recovery lease. */
export class ConversationService {
  private readonly records: ConversationRepository;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly isActive: (id: string) => boolean;
  private readonly fail: WorkspaceErrorFactory;
  private readonly listLimit: number;

  constructor(input: {
    records: ConversationRepository;
    now(): number;
    newId(): string;
    isActive(id: string): boolean;
    createError: WorkspaceErrorFactory;
    listLimit: number;
  }) {
    this.records = input.records;
    this.now = input.now;
    this.newId = input.newId;
    this.isActive = input.isActive;
    this.fail = input.createError;
    this.listLimit = input.listLimit;
  }

  create(input: { title?: string; boundAccountId?: string | null }): ConversationRecord {
    return this.records.save(
      this.newId(),
      {
        ...(input.boundAccountId !== undefined ? { boundAccountId: input.boundAccountId } : {}),
        title: input.title ?? '研究会话',
        pinned: false,
        archived: false,
        messages: [],
        piMessages: [],
        events: [],
        status: 'IDLE',
      },
      0,
    );
  }

  list(input: ConversationQuery): Array<Record<string, unknown>> {
    return this.records.search({ ...input, limit: input.limit ?? this.listLimit }).map((record) => {
      const { messages: _messages, piMessages: _piMessages, events: _events, ...summary } = record;
      return summary;
    });
  }

  get(id: string): PublicConversation {
    return publicConversation(this.records.require(id));
  }

  update(input: {
    id: string;
    revision?: number;
    title?: string;
    pinned?: boolean;
    archived?: boolean;
  }): PublicConversation {
    if (this.isActive(input.id)) throw this.fail('CHAT_BUSY', '会话正在回答，请完成后修改。', 409);
    const record = this.records.require(input.id);
    if (record.status === 'RUNNING')
      throw this.fail('CHAT_BUSY', '会话正在回答；中断的会话需先恢复。', 409);
    const changes: Partial<Pick<ConversationRecord, 'title' | 'pinned' | 'archived'>> = {};
    if (input.title !== undefined) changes.title = input.title;
    if (input.pinned !== undefined) changes.pinned = input.pinned;
    if (input.archived !== undefined) changes.archived = input.archived;
    return publicConversation(
      this.records.save(record.id, { ...record, ...changes }, input.revision ?? record.revision),
    );
  }

  recover(input: { id: string; revision: number }): PublicConversation {
    const record = this.records.require(input.id);
    if (
      record.status !== 'RUNNING' ||
      this.isActive(input.id) ||
      typeof record.runExpiresAt !== 'number' ||
      !Number.isFinite(record.runExpiresAt) ||
      record.runExpiresAt >= this.now()
    ) {
      throw this.fail('CHAT_BUSY', '会话仍可能运行，暂不能恢复。', 409);
    }
    return publicConversation(
      this.records.save(
        record.id,
        {
          ...record,
          status: 'FAILED',
          lastError: {
            code: 'INTERRUPTED',
            message: '上轮未正常结束；请先核对已保存文件、草稿和操作记录，再发起新问题。',
          },
        },
        input.revision,
      ),
    );
  }
}

export class InboxService {
  private readonly records: InboxRepository;
  private readonly listLimit: number;

  constructor(records: InboxRepository, listLimit: number) {
    this.records = records;
    this.listLimit = listLimit;
  }

  list(
    input: { limit?: number; offset?: number },
    context: { actor: string; allowedScopes?: readonly string[] },
  ): NotificationRecord[] {
    return this.records
      .list({ limit: input.limit ?? this.listLimit, offset: input.offset ?? 0 })
      .filter(
        (record) =>
          context.actor !== 'model' ||
          (record.requiredScopes ?? []).every((scope) => context.allowedScopes?.includes(scope)),
      );
  }

  markRead(input: { id: string; revision: number }): NotificationRecord {
    const record = this.records.require(input.id);
    return this.records.save(record.id, { ...record, read: true }, input.revision);
  }
}

export class PreferencesService {
  private readonly records: PreferencesRepository;

  constructor(records: PreferencesRepository) {
    this.records = records;
  }

  get(): Preferences {
    return (
      this.records.get() ?? {
        id: 'display',
        revision: 0,
        language: 'zh',
        timezone: 'Asia/Shanghai',
      }
    );
  }

  update(input: {
    revision?: number;
    language: Preferences['language'];
    timezone: string;
  }): Preferences {
    return this.records.save(
      { language: input.language, timezone: input.timezone },
      input.revision ?? this.get().revision,
    );
  }
}
