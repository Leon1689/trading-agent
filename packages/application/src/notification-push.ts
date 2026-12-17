import { AppleSendSchema, type AppleSend } from '../../contracts/src/phone-push.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import {
  PushOutcomeSchema,
  PushNoticeSchema,
  PushSendSchema,
} from '../../contracts/src/notification-push.ts';
import type {
  PushChannel,
  PushNotice,
  PushPermit,
  PushSend,
  PushRecord,
  PushResult,
  PushOutcome,
  PushReview,
} from '../../contracts/src/notification-push.ts';

export interface PushHuman {
  actor: 'human';
  humanSessionId: string;
  signal: AbortSignal;
}
interface Notice extends PushNotice {
  read: boolean;
  archivedAt?: string | null;
}
type Claim = Pick<PushRecord, 'attempt' | 'id' | 'startedAt' | 'noticeRevision'>;
export interface NotificationPushPorts {
  now(): number;
  generateId(): string;
  channel(): PushChannel;
  issue(approval: Omit<PushPermit, 'proof'>, session: string): string;
  matches(approval: PushPermit, session: string): boolean;
  transaction<T>(work: () => T): T;
  notice(id: string): Notice;
  receipt(id: string): PushRecord | null;
  reserve(value: Claim): void;
  finish(value: Claim, status: PushOutcome): void;
  verify(signal: AbortSignal): Promise<boolean>;
  send(signal: AbortSignal): Promise<'QUEUED' | 'REJECTED' | 'UNKNOWN'>;
}

function authorize(human: PushHuman): void {
  if (human?.actor !== 'human' || !human.humanSessionId || !human.signal)
    throw new TradingError('PUSH_HUMAN_REQUIRED', '请本人在收件箱核对后操作。', 403);
  human.signal.throwIfAborted();
}
function stale(): never {
  throw new TradingError('PUSH_REVIEW_EXPIRED', '通知、会话或投递状态已变化，请重新核对。', 409);
}
function result(r: Claim, status: PushOutcome): PushResult {
  return { id: r.id, noticeRevision: r.noticeRevision, startedAt: r.startedAt, status };
}

/** Only an authenticated user can request one generic message. Neither
 * notification content nor the review permit enters the transport port. */
export class NotificationPushService {
  private readonly ports: NotificationPushPorts;
  private readonly active = new Set<string>();
  constructor(ports: NotificationPushPorts) {
    this.ports = ports;
  }

  channel(human: PushHuman): PushChannel {
    authorize(human);
    return this.ports.channel();
  }

  private current(input: PushNotice): Notice {
    const notice = this.ports.notice(input.id);
    if (notice.id !== input.id || notice.revision !== input.revision) stale();
    return notice;
  }
  preview(input: PushNotice, human: PushHuman): PushReview {
    authorize(human);
    const parsed = PushNoticeSchema.safeParse(input);
    if (!parsed.success) stale();
    const p = this.ports;
    const notice = this.current(parsed.data);
    const id = notice.id;
    const stored = p.receipt(id);
    if (stored) {
      if (stored.id !== id || stored.noticeRevision > notice.revision) stale();
      if (stored.status === 'PENDING' && this.active.has(stored.attempt))
        return { status: 'PENDING', id, startedAt: stored.startedAt };
      // The process may have stopped after writing the claim and before recording
      // a receipt. Never infer non-delivery or send a second time on restart.
      return {
        status: 'RECORDED',
        result: result(stored, stored.status === 'PENDING' ? 'UNKNOWN' : stored.status),
      };
    }
    if (notice.read || notice.archivedAt) return { status: 'INELIGIBLE', id };
    const channel = p.channel();
    if (channel.state !== 'CONFIGURED') return { status: channel.state, id };
    const draft = {
      id,
      revision: notice.revision,
      expiresAt: new Date(p.now() + 60_000).toISOString(),
    };
    return { status: 'READY', permit: { ...draft, proof: p.issue(draft, human.humanSessionId) } };
  }

  private available(item: PushSend | AppleSend, human: PushHuman): boolean {
    const left = Date.parse(item.expiresAt) - this.ports.now();
    if (
      human.signal.aborted ||
      left <= 0 ||
      left > 60_000 ||
      this.ports.channel().state !== 'CONFIGURED'
    )
      return false;
    const current = this.ports.notice(item.id);
    return (
      current.id === item.id &&
      current.revision === item.revision &&
      !current.read &&
      !current.archivedAt
    );
  }

  async deliver(input: PushSend | AppleSend, human: PushHuman): Promise<PushResult> {
    authorize(human);
    const parsed =
      this.ports.channel().provider === 'APPLE_WEB_PUSH'
        ? AppleSendSchema.safeParse(input)
        : PushSendSchema.safeParse(input);
    if (!parsed.success) stale();
    const item = parsed.data;
    const p = this.ports;
    if (!p.matches(item, human.humanSessionId)) stale();
    if (this.active.size)
      throw new TradingError('PUSH_BUSY', '有通知正在核对或投递。请稍后查阅状态。', 409);
    const claim = p.transaction(() => {
      if (!this.available(item, human) || p.receipt(item.id)) stale();
      const r = {
        id: item.id,
        noticeRevision: item.revision,
        startedAt: new Date(p.now()).toISOString(),
        attempt: p.generateId(),
      };
      p.reserve(r);
      return r;
    });
    this.active.add(claim.attempt);
    let sent = false;
    let outcome: PushOutcome;
    try {
      try {
        const verified = await p.verify(human.signal);
        if (human.signal.aborted) outcome = 'CANCELLED';
        else if (!verified) outcome = 'RECIPIENT_UNVERIFIED';
        else {
          // A read/archival, revocation or logout may have happened during validation.
          const valid = p.transaction(() => {
            const pending = p.receipt(item.id);
            return (
              pending?.status === 'PENDING' &&
              pending.id === item.id &&
              pending.attempt === claim.attempt &&
              pending.noticeRevision === item.revision &&
              pending.startedAt === claim.startedAt &&
              this.available(item, human)
            );
          });
          if (!valid || human.signal.aborted) outcome = 'CANCELLED';
          else {
            sent = true;
            const response = await p.send(human.signal);
            outcome = response === 'QUEUED' || response === 'REJECTED' ? response : 'UNKNOWN';
          }
        }
      } catch {
        outcome = sent ? 'UNKNOWN' : human.signal.aborted ? 'CANCELLED' : 'RECIPIENT_UNVERIFIED';
      }
      const status = PushOutcomeSchema.parse(outcome);
      p.transaction(() => p.finish(claim, status));
      return result(claim, status);
    } finally {
      this.active.delete(claim.attempt);
    }
  }
}
