import {
  AmendmentRequestSchema,
  AmendmentReviewRequestSchema,
  AmendmentChallengeSchema,
  AmendmentReleaseSchema,
  AmendmentConfirmSchema,
  AmendmentReleaseResultSchema,
} from '../../contracts/src/paper-amendment.ts';
import type {
  AmendmentReviewRequest,
  AmendmentChallenge,
  AmendmentBasis,
  AmendmentStatus,
} from '../../contracts/src/paper-amendment.ts';
import { checkAmendment as check } from '../../domain/src/paper-amendment.ts';
import {
  preflight,
  verifyDispatch,
  currentAmendment,
  scope,
  checkAtGateway,
  validateRead,
} from './amendment-checks.ts';
import type { AmendmentActor, AmendmentPorts, RequestKey } from './amendment-checks.ts';
import { outcome, recordAmendment } from './amendment-outcomes.ts';

type Frozen = {
  owner: string;
  key: string;
  input: AmendmentReviewRequest;
  expires: number;
  guard: string;
  basis: AmendmentBasis;
};
/** No draft, model, monitor or automatic retry port can create or redeem a card. */
export class PaperAmendments {
  private readonly p: AmendmentPorts;
  private readonly cards = new Map<string, Frozen>();
  constructor(ports: AmendmentPorts) {
    this.p = ports;
  }
  status(raw: unknown, ctx: AmendmentActor): AmendmentStatus {
    const input = AmendmentRequestSchema.parse(raw);
    return this.p.orders.repository.transaction(() => currentAmendment(this.p, input, ctx).status);
  }
  private owner(input: RequestKey, ctx: AmendmentActor): string {
    return this.p.orders.hash([ctx.humanSessionId, input.accountId, input.orderId]);
  }
  private key(input: RequestKey, ctx: AmendmentActor): string {
    return this.p.orders.hash([this.owner(input, ctx), input.revision, input.selectionRevision]);
  }
  async review(raw: unknown, ctx: AmendmentActor): Promise<AmendmentChallenge> {
    const input = AmendmentReviewRequestSchema.parse(raw);
    const p = this.p;
    const d = p.orders;
    const before = d.repository.transaction(() => preflight(p, input, ctx));
    const basis = await checkAtGateway(p, input, before, ctx);
    const final = d.repository.transaction(() => preflight(p, input, ctx));
    check(final.guard === before.guard);
    const { orderId, accountId, revision, selectionRevision, action } = input;
    const expires = Math.min(
      d.now() + 120000,
      action === 'DECLINE'
        ? Infinity
        : Math.min(
            Date.parse(basis.estimate.observedAt) + Math.min(120000, d.previewTtlMs()),
            Date.parse(basis.observed.observedAt) + 120000,
            action === 'ACCEPT'
              ? Date.parse(final.current.prior!.amendment.requestedAt) + 120000
              : Infinity,
          ),
    );
    check(expires > d.now(), 'AMENDMENT_EXPIRED');
    const owner = this.owner(input, ctx);
    for (const [id, card] of this.cards)
      if (card.owner === owner || card.expires <= d.now()) this.cards.delete(id);
    check(this.cards.size < 100, 'CHALLENGE_LIMIT', 429);
    const result = AmendmentChallengeSchema.parse({
      orderId,
      accountId,
      revision,
      selectionRevision,
      action,
      environment: 'PAPER',
      basis,
      expiresAt: new Date(expires).toISOString(),
      challengeId: d.createToken(),
      warningMessages: action === 'MODIFY' ? [] : final.current.prior?.amendment.warnings,
      changesQuantity: false,
      newOrder: false,
    });
    this.cards.set(result.challengeId, {
      owner,
      key: this.key(input, ctx),
      input,
      expires,
      guard: before.guard,
      basis,
    });
    return result;
  }
  private take(input: RequestKey & { challengeId: string }, ctx: AmendmentActor): Frozen {
    scope(input, ctx);
    const record = this.cards.get(input.challengeId);
    check(record && record.owner === this.owner(input, ctx), 'AMENDMENT_CONFIRMATION', 403);
    this.cards.delete(input.challengeId);
    check(
      record.key === this.key(input, ctx) && record.expires > this.p.orders.now(),
      'AMENDMENT_CONFIRMATION',
      403,
    );
    return record;
  }
  release(
    raw: unknown,
    ctx: AmendmentActor,
  ): ReturnType<typeof AmendmentReleaseResultSchema.parse> {
    const input = AmendmentReleaseSchema.parse(raw);
    this.take(input, ctx);
    const { orderId, accountId, revision, selectionRevision } = input;
    return { orderId, accountId, revision, selectionRevision, released: true };
  }
  async confirm(raw: unknown, ctx: AmendmentActor): Promise<AmendmentStatus> {
    const input = AmendmentConfirmSchema.parse(raw);
    const card = this.take(input, ctx);
    const p = this.p;
    const d = p.orders;
    const { action } = card.input;
    const guard = (): ReturnType<typeof preflight> => {
      const current = preflight(p, card.input, ctx);
      check(current.guard === card.guard && card.expires > d.now(), 'AMENDMENT_CHANGED');
      return current;
    };
    const before = d.repository.transaction(guard);
    const verified = await checkAtGateway(p, card.input, before, ctx, card.basis);
    const { terms } = verified;
    const prior = before.current.prior;
    const reserved = d.repository.transaction(() => {
      const { current } = guard();
      return recordAmendment(p, current.row, verified, {
        kind: 'START',
        action,
        id: action === 'MODIFY' ? d.createId() : prior!.amendment.id,
        originalLimit: terms.fields.limitPrice,
        targetLimit: terms.targetLimit,
      });
    });
    // A dropped browser may have reached the broker. Always persist a conservative outcome.
    let result: ReturnType<typeof outcome>;
    let stopped = false;
    try {
      const signal = AbortSignal.any([
        ctx.signal,
        AbortSignal.timeout(Math.max(1, card.expires - d.now())),
      ]);
      const dispatch = (): void => {
        try {
          signal.throwIfAborted();
          d.repository.transaction(() =>
            verifyDispatch(p, card.input, ctx, before, reserved, card.expires),
          );
        } catch (error) {
          stopped = true;
          throw error;
        }
      };
      const response =
        action === 'MODIFY'
          ? await p.modify(terms, signal, dispatch)
          : await d.gateway.reply(prior!.replyId!, action === 'ACCEPT', signal, dispatch);
      result = outcome(response, action, verified, prior?.replyId ?? null);
    } catch {
      // Only a synchronous pre-dispatch failure proves the write was never sent.
      if (stopped && action !== 'MODIFY' && prior?.replyId) {
        result = {
          event: { kind: 'WARNING', messages: prior.amendment.warnings },
          replyId: prior.replyId,
        };
      } else result = { event: { kind: 'RESULT', stage: stopped ? 'ABORTED' : 'UNKNOWN' } };
    }
    const row = d.repository.transaction(() => {
      const current = d.repository.require(input.orderId);
      check(
        current.revision === reserved.row.revision &&
          current.amendment?.stage === 'SUBMITTING' &&
          current.amendment.id === reserved.journal.amendment.id &&
          p.key() === reserved.journal.gatewayKey,
      );
      return recordAmendment(p, current, verified, result.event, result.replyId).row;
    });
    return this.status(
      {
        orderId: input.orderId,
        accountId: input.accountId,
        selectionRevision: input.selectionRevision,
        revision: row.revision,
        humanReviewed: true,
      },
      ctx,
    );
  }
  async reconcile(raw: unknown, ctx: AmendmentActor): Promise<AmendmentStatus> {
    const input = AmendmentRequestSchema.parse(raw);
    const p = this.p;
    const { repository, now } = p.orders;
    const initial = repository.transaction(() => currentAmendment(p, input, ctx));
    const previous = initial.prior;
    check(previous && initial.status.canReconcile, 'AMENDMENT_PENDING');
    const { basis } = previous;
    const seen = validateRead(await p.inspect(basis.terms, ctx.signal), basis.terms, now());
    const row = repository.transaction(() => {
      const current = currentAmendment(p, input, ctx);
      check(
        current.status.canReconcile &&
          current.prior?.hash === previous.hash &&
          Date.parse(seen.observedAt) >= Date.parse(previous.amendment.updatedAt),
        'AMENDMENT_CHANGED',
      );
      const terminal = ['Cancelled', 'Canceled', 'Expired', 'Rejected', 'Filled'].includes(
        seen.status,
      );
      return recordAmendment(
        p,
        current.row,
        basis,
        { kind: 'OBSERVE', limitPrice: seen.limitPrice, brokerStatus: seen.status, terminal },
        undefined,
        seen,
      ).row;
    });
    return this.status({ ...input, revision: row.revision }, ctx);
  }
}
