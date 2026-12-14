export interface ChatFeedbackInput {
  chatId: string;
  chatRevision: number;
  messageIndex: number;
  rating: 'good' | 'bad';
  note: string;
}
export interface ChatFeedbackRecord extends ChatFeedbackInput {
  id: string;
  revision: number;
  createdAt: string;
  updatedAt?: string;
}

export interface FeedbackHumanContext {
  actor: 'human';
  authority: 'HUMAN_UI';
}
export interface ChatFeedbackPorts {
  chats: {
    read(id: string): {
      revision: number;
      status: string;
      deleted: boolean;
      messages: readonly { role: string }[];
    };
  };
  records: { create(input: ChatFeedbackInput & { createdAt: string }): ChatFeedbackRecord };
  now(): number;
  fail(code: string, message: string, status?: number): Error;
}
