import {
  HumanReleaseResultSchema,
  type HumanChallenge,
} from '../../../../../packages/contracts/src/api.ts';
import type { ApiClient } from '../../shared/api.ts';
import { UiInputError } from '../../shared/input-error.ts';

type Handle = Pick<HumanChallenge, 'challengeId' | 'id' | 'revision'>;
export class ChallengeSession {
  private readonly client: Pick<ApiClient, 'write'>;
  private readonly issuing = new Set<Promise<void>>();
  async issuingReview(work: () => Promise<void>): Promise<void> {
    const operation = work();
    this.issuing.add(operation);
    try {
      await operation;
    } finally {
      this.issuing.delete(operation);
    }
  }
  async settled(): Promise<void> {
    await Promise.allSettled(this.issuing);
    await Promise.allSettled(this.pending.values());
  }
  private readonly active = new Map<string, Handle>();
  private readonly pending = new Map<string, Promise<void>>();
  constructor(client: Pick<ApiClient, 'write'>) {
    this.client = client;
  }
  hold(card: Handle): void {
    this.active.set(card.challengeId, {
      id: card.id,
      revision: card.revision,
      challengeId: card.challengeId,
    });
  }
  take(card: Handle): boolean {
    const current = this.active.get(card.challengeId);
    if (!current || current.id !== card.id || current.revision !== card.revision) return false;
    this.active.delete(card.challengeId);
    return true;
  }
  release(card: Handle): Promise<void> {
    const existing = this.pending.get(card.challengeId);
    if (existing) return existing;
    if (!this.take(card)) return Promise.resolve();
    const pending = this.close(card).finally(() => this.pending.delete(card.challengeId));
    this.pending.set(card.challengeId, pending);
    return pending;
  }
  private async close(card: Handle): Promise<void> {
    try {
      const result = await this.client.write(
        '/api/human/order-drafts/' + encodeURIComponent(card.id) + '/release',
        { revision: card.revision, challengeId: card.challengeId },
        HumanReleaseResultSchema,
      );
      if (result.id !== card.id || result.revision !== card.revision + 1)
        throw new Error('Unexpected review revision');
    } catch {
      throw new UiInputError('未收到本次确认作废回执。请刷新状态并重新核对，切勿重复提交。');
    }
  }
  async releaseAll(): Promise<void> {
    for (const card of this.active.values()) void this.release(card);
    const results = await Promise.allSettled(this.pending.values());
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
  }
}
// Keep in-flight revocations scoped to this authenticated client across an inbox remount.
const sessions = new WeakMap<Pick<ApiClient, 'write'>, ChallengeSession>();
export function reviewsForClient(client: Pick<ApiClient, 'write'>): ChallengeSession {
  const previous = sessions.get(client);
  if (previous) return previous;
  const next = new ChallengeSession(client);
  sessions.set(client, next);
  return next;
}
