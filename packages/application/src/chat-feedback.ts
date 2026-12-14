import type {
  ChatFeedbackInput,
  ChatFeedbackRecord,
  ChatFeedbackPorts,
  FeedbackHumanContext,
} from '../../domain/src/chat-feedback.ts';

export class ChatFeedbackService {
  private readonly ports: ChatFeedbackPorts;
  constructor(ports: ChatFeedbackPorts) {
    this.ports = ports;
  }
  record(input: ChatFeedbackInput, context: FeedbackHumanContext): ChatFeedbackRecord {
    if (context.actor !== 'human' || context.authority !== 'HUMAN_UI')
      throw this.ports.fail('PERMISSION_DENIED', '回答反馈需要独立的人类界面动作。', 403);
    const chat = this.ports.chats.read(input.chatId);
    if (chat.revision !== input.chatRevision)
      throw this.ports.fail('VERSION_CONFLICT', '回答所属会话已变化，请刷新后评价。', 409);
    if (chat.deleted || chat.status === 'RUNNING')
      throw this.ports.fail('CHAT_BUSY', '会话正在运行或已移入回收站。', 409);
    if (chat.messages[input.messageIndex]?.role !== 'assistant')
      throw this.ports.fail('INVALID_MESSAGE', '反馈目标必须是已完成的助手回答。');
    return this.ports.records.create({
      ...input,
      createdAt: new Date(this.ports.now()).toISOString(),
    });
  }
}
