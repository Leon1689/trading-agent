import { createRunDiagnostics } from '../../domain/src/run-diagnostics.ts';
import type { PublicConversation } from '../../domain/src/personal-workspace.ts';
import type { FileRecord } from '../../domain/src/files.ts';
import { grantedPrivateHistory, publicChat } from '../../domain/src/chat-turn.ts';
import type {
  BriefInput,
  BriefRecord,
  ChatForkInput,
  ChatSearchInput,
  ProfileRecord,
  ShareRecord,
  WorkspaceFeaturePorts,
} from '../../domain/src/workspace-features.ts';

/** Explicit workspace use cases; native sessions remain owned by Pi and links stay local snapshots. */
export class WorkspaceFeatureService {
  private readonly ports: WorkspaceFeaturePorts;
  private readonly activeBriefs = new Set<string>();
  constructor(ports: WorkspaceFeaturePorts) {
    this.ports = ports;
  }

  searchChats(input: ChatSearchInput): Record<string, unknown> {
    const result = this.ports.chats.search({
      ...input,
      limit: input.limit ?? this.ports.limits.listLimit,
    });
    return {
      ...result,
      items: result.items.map((record) => {
        const { messages, piMessages: _native, events: _events, ...summary } = record;
        const preview =
          messages
            .find((message) =>
              message.content.toLocaleLowerCase().includes((input.query ?? '').toLocaleLowerCase()),
            )
            ?.content.slice(0, 240) ?? '';
        return { ...summary, preview };
      }),
    };
  }
  setChatDeleted(input: { id: string; revision: number }, deleted: boolean): PublicConversation {
    const chat = this.ports.chats.require(input.id);
    if (chat.status === 'RUNNING')
      throw this.ports.fail('CHAT_BUSY', '会话正在运行，不能移动。', 409);
    return publicChat(
      this.ports.chats.save(
        chat.id,
        { ...chat, deleted, deletedAt: deleted ? new Date(this.ports.now()).toISOString() : null },
        input.revision,
      ),
    );
  }
  async forkChat(input: ChatForkInput): Promise<PublicConversation> {
    const chat = this.ports.chats.require(input.id);
    if (chat.revision !== input.revision || chat.status === 'RUNNING' || chat.deleted)
      throw this.ports.fail('CHAT_BUSY', '会话版本已改变或无法编辑，请刷新。', 409);
    const message = chat.messages[input.messageIndex];
    if (message?.role !== 'user')
      throw this.ports.fail('INVALID_MESSAGE', '请选择用户消息并输入替换问题。');
    const targetId = this.ports.newId();
    const prior = chat.messages.slice(0, input.messageIndex);
    const historyScopes = grantedPrivateHistory({ ...chat, messages: prior, historyScopes: [] });
    let nativeFork: unknown = null;
    if (typeof message.nativeUserEntryId === 'string' && this.ports.sessions.fork) {
      nativeFork = await this.ports.sessions.fork({
        sourceChatId: chat.id,
        targetChatId: targetId,
        userEntryId: message.nativeUserEntryId,
      });
    }
    const current = this.ports.chats.require(chat.id);
    if (current.revision !== chat.revision || current.status === 'RUNNING' || current.deleted)
      throw this.ports.fail('CHAT_BUSY', '原会话已改变，本次编辑分支未保存。', 409);
    if (!nativeFork && prior.length !== 0)
      throw this.ports.fail(
        'PI_FORK_REQUIRED',
        '此消息尚未绑定Pi原生条目，不能安全保留前文；请新建会话或完成原生会话迁移后重试。',
        409,
      );
    return publicChat(
      this.ports.chats.save(
        targetId,
        {
          ...(chat.boundAccountId !== undefined ? { boundAccountId: chat.boundAccountId } : {}),
          title: input.title ?? `${chat.title} · 编辑分支`,
          pinned: false,
          archived: false,
          deleted: false,
          status: 'IDLE',
          messages: prior,
          piMessages: [],
          events: [],
          historyScopes,
          draft: input.replacement,
          forkedFrom: { chatId: chat.id, messageIndex: input.messageIndex },
          nativePi: !!nativeFork,
        },
        0,
      ),
    );
  }
  describeNative(id: string): unknown {
    if (!this.ports.sessions.describe)
      throw this.ports.fail('PI_SESSION_UNAVAILABLE', '当前不是Pi原生会话运行器。', 409);
    this.ports.chats.require(id);
    return this.ports.sessions.describe(id);
  }
  async exportNative(id: string): Promise<FileRecord> {
    if (!this.ports.sessions.export)
      throw this.ports.fail('PI_SESSION_UNAVAILABLE', '当前不是Pi原生会话运行器。', 409);
    this.ports.chats.require(id);
    const content = await this.ports.sessions.export(id);
    return this.ports.files.import({
      name: `pi-${id}.jsonl`,
      mimeType: 'application/x-ndjson',
      content,
    });
  }
  createShare(input: {
    sourceType: 'chat' | 'file';
    sourceId: string;
    expiresInHours: number;
  }): Record<string, unknown> {
    let title: string;
    let content: string;
    if (input.sourceType === 'chat') {
      const chat = this.ports.chats.require(input.sourceId);
      if (chat.deleted || chat.status === 'RUNNING')
        throw this.ports.fail('CHAT_BUSY', '请等待会话结束。', 409);
      title = chat.title;
      content = chat.messages
        .map((message) => `## ${message.role}\n\n${message.content}`)
        .join('\n\n');
    } else {
      const file = this.ports.files.require(input.sourceId);
      if (typeof file.content !== 'string')
        throw this.ports.fail('TEXT_REQUIRED', '只能分享文本报告。');
      title = file.name;
      content = file.content;
    }
    if (this.ports.textBytes(content) > this.ports.limits.textFileBytes)
      throw this.ports.fail('CONTENT_TOO_LARGE', '分享内容超过限制。');
    const token = this.ports.newShareToken();
    const id = this.ports.digestToken(token);
    const expiresAt = new Date(this.ports.now() + input.expiresInHours * 3_600_000).toISOString();
    const share = this.ports.shares.save(
      id,
      {
        title,
        content,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        expiresAt,
        revoked: false,
        mode: 'LOCAL_LINK_SNAPSHOT',
      },
      0,
    );
    return {
      id: share.id,
      revision: share.revision,
      title,
      expiresAt,
      urlPath: `/share/${token}`,
      mode: share.mode,
      warning: '此链接在本机应用地址可读；未部署公网。取得链接者可读此快照，撤销后失效。',
    };
  }
  listShares(): Array<Omit<ShareRecord, 'content'>> {
    return this.ports.shares.list(this.ports.limits.listLimit).map((record) => {
      const { content: _content, ...summary } = record;
      return summary;
    });
  }
  revokeShare(input: { id: string; revision: number }): ShareRecord {
    const record = this.ports.shares.require(input.id);
    return this.ports.shares.save(record.id, { ...record, revoked: true }, input.revision);
  }
  readShare(token: string): Record<string, unknown> {
    const record = this.ports.shares.get(this.ports.digestToken(token));
    if (!record || record.revoked || !(Date.parse(record.expiresAt) > this.ports.now()))
      throw this.ports.fail('NOT_FOUND', '分享不存在、已撤销或已过期。', 404);
    return {
      title: record.title,
      content: record.content,
      expiresAt: record.expiresAt,
      mode: record.mode,
    };
  }
  createBrief(input: BriefInput): BriefRecord {
    if (input.intervalMs < this.ports.limits.minIntervalMs)
      throw this.ports.fail('INVALID_INTERVAL', '简报周期低于服务端下限。');
    return this.ports.briefs.save(
      this.ports.newId(),
      {
        ...input,
        nextRunAt: this.ports.now(),
        lastRunAt: null,
        lastError: null,
        delivery: 'LOCAL_REPORT_AND_INBOX',
        schedulerRunning: this.ports.limits.schedulerEnabled,
      },
      0,
    );
  }
  listBriefs(): BriefRecord[] {
    return this.ports.briefs.list(this.ports.limits.listLimit);
  }
  updateBrief(input: { id: string; revision: number; enabled: boolean }): BriefRecord {
    const record = this.ports.briefs.require(input.id);
    return this.ports.briefs.save(
      record.id,
      { ...record, enabled: input.enabled, nextRunAt: this.ports.now() },
      input.revision,
    );
  }
  getProfile(): ProfileRecord {
    return (
      this.ports.profile.get() ?? {
        id: 'local',
        revision: 0,
        displayName: '个人研究者',
        bio: '',
        mode: 'LOCAL_SINGLE_USER',
      }
    );
  }
  updateProfile(input: { revision: number; displayName: string; bio?: string }): ProfileRecord {
    return this.ports.profile.save(
      { displayName: input.displayName, bio: input.bio ?? '', mode: 'LOCAL_SINGLE_USER' },
      input.revision,
    );
  }
  async runBrief(
    id: string,
    signal?: AbortSignal,
    manual = true,
    traceId?: string,
  ): Promise<Record<string, unknown>> {
    signal?.throwIfAborted();
    if (this.activeBriefs.has(id)) throw this.ports.fail('BRIEF_BUSY', '简报正在生成。', 409);
    const record = this.ports.briefs.require(id);
    const diagnostics = createRunDiagnostics({
      taskId: this.ports.newId(),
      traceId,
      now: this.ports.now(),
      manual,
    });
    this.activeBriefs.add(id);
    let started = false;
    try {
      this.ports.audit({ operation: 'brief.run', briefId: id, diagnostics, status: 'STARTED' });
      started = true;
      const result = await this.ports.researchBrief({ symbols: record.symbols }, signal, {
        traceId: diagnostics.traceId,
        taskId: diagnostics.taskId,
      });
      signal?.throwIfAborted();
      if (
        !result.results.some((item) =>
          Object.values(item.sections).some(
            (section) => section && !('unavailable' in section && section.unavailable),
          ),
        )
      )
        throw this.ports.fail('DATA_UNAVAILABLE', '简报未取得任何可用资料。', 503);
      const content = `# ${record.name}\n\n生成于 ${new Date(this.ports.now()).toISOString()}。以下是带来源的研究资料，不是交易指令。\n\n${result.results.map((item) => `## ${item.symbol}\n\n\`\`\`json\n${JSON.stringify(item.sections, null, 2)}\n\`\`\``).join('\n\n')}`;
      return this.ports.transaction(() => {
        const current = this.ports.briefs.require(id);
        if (current.revision !== record.revision)
          throw this.ports.fail('VERSION_CONFLICT', '简报配置已改变，本次结果未保存。', 409);
        const file = this.ports.files.import({
          name: `brief-${id}-${this.ports.now()}.md`,
          content,
          mimeType: 'text/markdown',
        });
        const notification = this.ports.notifications.create({
          title: record.name,
          briefId: id,
          diagnostics,
          fileId: file.id,
          read: false,
          delivery: 'LOCAL_INBOX',
          observedAt: new Date(this.ports.now()).toISOString(),
        });
        const brief = this.ports.briefs.save(
          id,
          {
            ...current,
            lastRunAt: new Date(this.ports.now()).toISOString(),
            nextRunAt: this.ports.now() + record.intervalMs,
            lastError: null,
            lastFileId: file.id,
            diagnostics,
          },
          current.revision,
        );
        this.ports.audit({
          operation: 'brief.run',
          briefId: id,
          diagnostics,
          status: 'OK',
          fileId: file.id,
        });
        return { brief, fileId: file.id, notification };
      });
    } catch (error) {
      if (!started) throw error;
      const current = this.ports.briefs.require(id);
      if (signal?.aborted || current.revision !== record.revision) {
        this.ports.audit({
          operation: 'brief.run',
          briefId: id,
          diagnostics,
          status: signal?.aborted ? 'ABORTED' : 'DISCARDED',
          code: signal?.aborted ? 'BRIEF_ABORTED' : 'VERSION_CONFLICT',
        });
      } else {
        const code = this.ports.failureCode(error);
        this.ports.transaction(() => {
          this.ports.briefs.save(
            id,
            {
              ...current,
              diagnostics,
              nextRunAt: this.ports.now() + record.intervalMs,
              lastError: { code, message: '简报未生成，请核对数据源。' },
            },
            current.revision,
          );
          this.ports.audit({
            operation: 'brief.run',
            briefId: id,
            diagnostics,
            status: 'FAILED',
            code,
          });
        });
      }
      throw error;
    } finally {
      this.activeBriefs.delete(id);
    }
  }
}
