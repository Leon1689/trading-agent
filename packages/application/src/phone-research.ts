import {
  PhoneTextSchema,
  PhoneRevisionSchema,
  PhoneToolEventSchema,
} from '../../contracts/src/private-mobile.ts';
import {
  ChatJobEventsSchema,
  ChatJobMetadataSchema,
  type ChatStreamEvent,
} from '../../contracts/src/chat-stream.ts';
import { ChatCheckpointPayloadSchema } from '../../contracts/src/chat-checkpoint.ts';
import { ChatTaskResultSchema } from '../../contracts/src/chat-task-results.ts';
import { ChatSchema } from '../../contracts/src/workbench-views.ts';
import { chatJobStartSchema, type chatJobReadSchema } from '../../contracts/src/chat-jobs.ts';
import type { AccountSelection } from '../../contracts/src/account-selection.ts';
import {
  PhoneTurnSchema,
  type PhoneTurn,
  type PhoneQuestion,
} from '../../contracts/src/private-mobile.ts';
import { TRADING_TASK_NAMES } from '../../contracts/src/trading-tasks.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

type Result = unknown | Promise<unknown>;
export interface PhoneContext {
  actor: 'human';
  humanSessionId: string;
  traceId: string;
  signal: AbortSignal;
  selectionSignal: AbortSignal;
  selectedAccountId?: string;
}
export interface PhoneResearchPorts {
  create(input: { title: string }, context: PhoneContext): Result;
  start(
    chatId: string,
    input: ReturnType<typeof chatJobStartSchema.parse>,
    context: PhoneContext,
  ): Result;
  read(
    input: ReturnType<typeof chatJobReadSchema.parse>,
    context: PhoneContext & { allowedScopes: readonly string[] },
  ): Result;
}
const scopes = ['market', 'compute', 'predict'] as const;
const tasks = new Set<string>(TRADING_TASK_NAMES);
const fail = (code: string): never => {
  throw new TradingError(code, '请在电脑核对本轮状态，未自动重试。', 409);
};
interface Current {
  id: string;
  chatId: string;
  view: PhoneTurn;
  cursor: number;
  tools: Map<string, PhoneTurn['tools'][number]>;
  completedRevision?: number;
  restartAfter?: string;
}
function project(turn: Current, event: ChatStreamEvent): void {
  if (
    event.chatId !== turn.chatId ||
    event.taskId !== turn.id ||
    event.requiredScopes.some((x) => !scopes.some((scope) => scope === x))
  )
    fail('MOBILE_TURN_SCOPE');
  const v = turn.view;
  if (event.type === 'chat.turn.checkpoint') {
    const { checkpoint } = ChatCheckpointPayloadSchema.parse(event.payload);
    v.text = '';
    v.truncated = checkpoint.partial;
    v.warnings = [];
    v.sources = [];
    v.symbols = [];
    turn.tools.clear();
    for (const nested of checkpoint.events) project(turn, nested);
  } else if (event.type === 'chat.turn.delta' || event.type === 'chat.message.snapshot') {
    const text = PhoneTextSchema.parse(event.payload.text);
    const combined = event.type === 'chat.message.snapshot' ? text : v.text + text;
    v.truncated ||= combined.length > 64000;
    v.text = combined.slice(0, 64000);
  } else if (event.type === 'chat.turn.completed') {
    turn.completedRevision = PhoneRevisionSchema.parse(event.payload.chatRevision);
  } else if (event.type === 'chat.tool.started' || event.type === 'chat.tool.completed') {
    const tool = PhoneToolEventSchema.parse(event.payload);
    if (tasks.has(tool.name))
      turn.tools.set(tool.callId, {
        task: tool.name,
        state: event.type === 'chat.tool.started' ? 'STARTED' : tool.isError ? 'FAILED' : 'DONE',
      });
  } else if (event.type === 'chat.task.result') {
    const { result } = ChatTaskResultSchema.parse(event.payload);
    if (result.effects.length || result.submitted !== false) fail('MOBILE_EFFECT');
    if (result.task === 'research_market' && result.data) {
      const data = result.data;
      const tickers = [
        data.publicEvents?.query.company?.symbol,
        data.ibkrOptions?.query.symbol,
        ...(data.filingReport?.companies.map((c) => c.symbol) ?? []),
        ...data.securities.map((s) => s.symbol),
      ];
      for (const symbol of tickers)
        if (
          typeof symbol === 'string' &&
          /^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/.test(symbol) &&
          !v.symbols.includes(symbol) &&
          v.symbols.length < 12
        )
          v.symbols.push(symbol);
    }
    if (
      result.task === 'assess_position' &&
      result.data?.symbol &&
      /^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/.test(result.data.symbol) &&
      !v.symbols.includes(result.data.symbol) &&
      v.symbols.length < 12
    )
      v.symbols.push(result.data.symbol);
    for (const s of result.sources) {
      if (v.sources.length === 30) {
        v.truncated = true;
        break;
      }
      v.sources.push({
        label: s.label.slice(0, 200),
        source: s.source?.slice(0, 180) ?? null,
        asOf: s.asOf,
      });
    }
    const notes = [...result.missing.map((item) => item.reason), ...result.warnings];
    if (notes.length + v.warnings.length > 12) v.truncated = true;
    v.warnings.push(...notes.slice(0, 12 - v.warnings.length).map((x) => x.slice(0, 360)));
  } else if (event.type === 'chat.task.unavailable') v.truncated = true;
  v.tools = Array.from(turn.tools.values()).slice(-32);
}
/** One mobile conversation, no access to the desktop's chat catalogue or credentials. */
export class PhoneResearch {
  private readonly ports: PhoneResearchPorts;
  private chat: { id: string; revision: number } | null = null;
  private active: Current | null = null;
  private readonly seen = new Set<string>();
  private busy = false;
  private startUnconfirmed = false;
  private pending: Promise<PhoneTurn> | null = null;
  private allowance: number;
  constructor(ports: PhoneResearchPorts, limit: number) {
    this.ports = ports;
    this.allowance = limit;
  }
  get remaining(): number {
    return this.allowance;
  }
  get current(): string | null {
    return this.active?.view.requestId ?? null;
  }
  async ask(
    input: PhoneQuestion,
    selection: AccountSelection,
    context: PhoneContext,
  ): Promise<PhoneTurn> {
    context.signal.throwIfAborted();
    if (this.busy) throw new TradingError('MOBILE_BUSY', '请稍后查询本轮结果。', 409);
    if (this.startUnconfirmed) fail('MOBILE_TURN_UNKNOWN');
    if (this.active?.view.requestId === input.requestId) {
      if (
        this.active.view.question !== input.message ||
        this.active.restartAfter !== input.restartAfter
      )
        fail('MOBILE_CONFLICT');
      return this.read(input.requestId, context);
    }
    if (this.seen.has(input.requestId) || this.allowance < 1 || this.pending)
      fail('MOBILE_CONFLICT');
    // A failed or cancelled turn can alter the chat revision. A new user question
    // must refer to that terminal request. Do not reuse its context or quota.
    const previous = this.active?.view;
    if (previous?.state === 'FAILED' || previous?.state === 'CANCELLED') {
      if (input.restartAfter !== previous.requestId) fail('MOBILE_NOT_COMPLETE');
      this.chat = null;
    } else if (input.restartAfter !== undefined || (previous && previous.state !== 'COMPLETED'))
      fail('MOBILE_NOT_COMPLETE');
    this.busy = true;
    this.seen.add(input.requestId);
    this.allowance--;
    try {
      if (!this.chat) {
        const chat = ChatSchema.parse(
          await this.ports.create({ title: '手机研究 · Mobile' }, context),
        );
        if (
          chat.messages.length ||
          chat.status !== 'IDLE' ||
          chat.id === this.active?.chatId ||
          (chat.boundAccountId ?? null) !== selection.accountId
        )
          fail('MOBILE_CHAT_SCOPE');
        this.chat = { id: chat.id, revision: chat.revision };
      }
      context.signal.throwIfAborted();
      const command = chatJobStartSchema.parse({
        selection,
        expectedChatRevision: this.chat.revision,
        message: input.message,
        allowedScopes: [...scopes],
        attachments: [],
        requestId: input.requestId,
      });
      // A missing acknowledgement cannot authorize a second start on this grant.
      this.startUnconfirmed = true;
      const next = ChatJobMetadataSchema.parse(
        await this.ports.start(this.chat.id, command, context),
      );
      if (next.chatId !== this.chat.id) fail('MOBILE_TURN_SCOPE');
      const view: PhoneTurn = {
        requestId: input.requestId,
        question: input.message,
        state: 'QUEUED',
        text: '',
        truncated: false,
        symbols: [],
        tools: [],
        warnings: [],
        sources: [],
      };
      this.active = {
        chatId: this.chat.id,
        id: next.turnId,
        cursor: 0,
        view,
        tools: new Map(),
        restartAfter: input.restartAfter,
      };
      this.startUnconfirmed = false;
      context.signal.throwIfAborted();
      return PhoneTurnSchema.parse(view);
    } finally {
      this.busy = false;
    }
  }
  async read(requestId: string, context: PhoneContext): Promise<PhoneTurn> {
    context.signal.throwIfAborted();
    const current = this.active;
    if (!current || current.view.requestId !== requestId || this.busy)
      return fail('MOBILE_TURN_UNKNOWN');
    this.pending ??= this.advance(current, context).finally(() => {
      this.pending = null;
    });
    return this.pending;
  }
  private async advance(current: Current, context: PhoneContext): Promise<PhoneTurn> {
    if (current.view.state !== 'RUNNING' && current.view.state !== 'QUEUED')
      return PhoneTurnSchema.parse(current.view);
    const page = ChatJobEventsSchema.parse(
      await this.ports.read(
        { chatId: current.chatId, turnId: current.id, after: current.cursor, limit: 100 },
        { ...context, allowedScopes: scopes },
      ),
    );
    context.signal.throwIfAborted();
    const next = structuredClone(current);
    for (const event of page.events) {
      if (event.sequence <= next.cursor || event.sequence > page.lastEventId) fail('MOBILE_CURSOR');
      project(next, event);
      next.cursor = event.sequence;
    }
    if (!page.hasMore && next.cursor !== page.lastEventId) fail('MOBILE_CURSOR');
    next.view.state = page.hasMore ? 'RUNNING' : page.status;
    if (next.view.state === 'COMPLETED') {
      if (!next.completedRevision || !this.chat) return fail('MOBILE_COMPLETION');
      this.chat.revision = next.completedRevision;
    }
    if (next.view.state === 'FAILED' || next.view.state === 'CANCELLED') {
      next.view.tools = next.view.tools.map((item) =>
        item.state === 'STARTED' ? { ...item, state: 'FAILED' } : item,
      );
    }
    const output = PhoneTurnSchema.parse(next.view);
    this.active = next;
    return output;
  }
}
