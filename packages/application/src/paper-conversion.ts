import {
  ConversionRequestSchema,
  ConversionConfirmSchema,
  ConversionLookupSchema,
  ConversionReviewRequestSchema,
  ConversionChallengeSchema,
  ConversionReleaseSchema,
  ConversionReleasedSchema,
} from '../../contracts/src/paper-conversion.ts';
import type {
  ConversionStatus,
  ConversionChallenge,
  ConversionRequest,
  ConversionEntry,
  ConversionReviewRequest,
} from '../../contracts/src/paper-conversion.ts';
import { requireConversion as check } from '../../domain/src/paper-conversion.ts';
import type { ConversionPorts, ConversionActor } from './conversion-checks.ts';
import {
  conversionScope,
  currentConversion,
  conversionPreflight,
  prepareConversion,
  verifyConversionDispatch,
  readConversion,
} from './conversion-checks.ts';
import {
  appendConversion,
  reserveConversion,
  dispatchResult,
  observedConversion,
} from './conversion-outcomes.ts';
type Owner = Pick<ConversionRequest, 'accountId' | 'selectionRevision'>;
type Verification = {
  owner: string;
  request: ConversionReviewRequest;
  guard: string;
  card: ConversionChallenge;
};
export class PaperConversions {
  private readonly p: ConversionPorts;
  private readonly cards = new Map<string, Verification>();
  constructor(p: ConversionPorts) {
    this.p = p;
  }
  status(raw: unknown, ctx: ConversionActor): ConversionStatus {
    const i = ConversionRequestSchema.parse(raw);
    return this.p.d.repository.transaction(() => currentConversion(this.p, i, ctx).status);
  }
  private owner(i: Owner, ctx: ConversionActor): string {
    return this.p.d.hash([ctx.humanSessionId, i.accountId]);
  }
  private take(
    i: Owner & { revision: number; challengeId: string },
    ctx: ConversionActor,
  ): Verification {
    const stored = this.cards.get(i.challengeId);
    check(stored && stored.owner === this.owner(i, ctx), 'CONVERSION_CONFIRMATION', 403);
    this.cards.delete(i.challengeId);
    check(
      stored.card.revision === i.revision &&
        stored.card.selectionRevision === i.selectionRevision &&
        this.p.d.now() < Date.parse(stored.card.expiresAt),
      'CONVERSION_CONFIRMATION',
      403,
    );
    return stored;
  }
  release(raw: unknown, ctx: ConversionActor): ReturnType<typeof ConversionReleasedSchema.parse> {
    const i = ConversionReleaseSchema.parse(raw);
    conversionScope(i, ctx, true);
    this.take(i, ctx);
    const { accountId, selectionRevision, revision } = i;
    return { accountId, selectionRevision, revision, released: true };
  }
  async review(raw: unknown, ctx: ConversionActor): Promise<ConversionChallenge> {
    const i = ConversionReviewRequestSchema.parse(raw);
    const { p } = this;
    const { d } = p;
    const start = d.repository.transaction(() => conversionPreflight(p, i, ctx));
    const basis = await prepareConversion(p, i, ctx, start);
    const end = d.repository.transaction(() => conversionPreflight(p, i, ctx));
    check(start.guard === end.guard);
    const old = end.status.latest;
    const { accountId, selectionRevision, revision, action } = i;
    const { estimate } = basis;
    const active = action === 'CONVERT' || action === 'ACCEPT';
    const expires = Math.min(
      d.now() + Math.min(120000, d.previewTtlMs()),
      active ? Date.parse(estimate.quoteAt) + 30000 : Infinity,
      active ? Date.parse(estimate.ledgerAt) + 60000 : Infinity,
      active ? Date.parse(estimate.summaryAt) + 60000 : Infinity,
      action === 'ACCEPT' ? Date.parse(old!.startedAt) + 120000 : Infinity,
    );
    check(expires > d.now(), 'CONVERSION_STALE');
    const issued = ConversionChallengeSchema.parse({
      accountId,
      selectionRevision,
      revision,
      action,
      basis,
      environment: 'PAPER',
      challengeId: d.createToken(),
      expiresAt: new Date(expires).toISOString(),
      conversionId: action === 'CONVERT' ? d.createId() : old!.conversionId,
      clientOrderId: action === 'CONVERT' ? d.createClientId() : old!.clientOrderId,
      orderId: action === 'CANCEL' ? old!.orderId : null,
      observation: action === 'CANCEL' ? old!.observation : null,
      warnings: action === 'DECLINE' || action === 'ACCEPT' ? old!.warnings : [],
    });
    const owner = this.owner(i, ctx);
    for (const [id, row] of this.cards)
      if (row.owner === owner || Date.parse(row.card.expiresAt) <= d.now()) this.cards.delete(id);
    check(this.cards.size < 100, 'CHALLENGE_LIMIT', 429);
    this.cards.set(issued.challengeId, { guard: end.guard, owner, request: i, card: issued });
    return ConversionChallengeSchema.parse(issued);
  }
  private async send(
    reserved: ConversionEntry,
    prior: ConversionEntry | null,
    signal: AbortSignal,
    guard: () => void,
  ): Promise<unknown> {
    const { record: r } = reserved;
    const inst = r.basis.estimate.instrument;
    switch (r.action) {
      case 'CONVERT':
        return this.p.submit(inst, r.clientOrderId, signal, guard);
      case 'CANCEL':
        return this.p.cancel(inst, r.orderId!, signal, guard);
      case 'ACCEPT':
      case 'DECLINE':
        check(prior?.replyId);
        return this.p.reply(inst, prior.replyId, r.action === 'ACCEPT', signal, guard);
    }
  }
  async confirm(raw: unknown, ctx: ConversionActor): Promise<ConversionStatus> {
    const input = ConversionConfirmSchema.parse(raw);
    const { p } = this;
    const { d } = p;
    conversionScope(input, ctx);
    const { request: i, card, guard } = this.take(input, ctx);
    const expires = Date.parse(card.expiresAt);
    const verify = (): ReturnType<typeof conversionPreflight> => {
      const current = conversionPreflight(p, i, ctx);
      check(current.guard === guard && d.now() < expires, 'CONVERSION_CHANGED');
      return current;
    };
    const before = d.repository.transaction(verify);
    const basis = await prepareConversion(p, i, ctx, before, card.basis);
    const reserved = d.repository.transaction(() =>
      reserveConversion(p, verify().prior, card, basis),
    );
    let result: unknown;
    let stopped = false;
    try {
      const signal = AbortSignal.any([
        ctx.signal,
        AbortSignal.timeout(Math.max(1, expires - d.now())),
      ]);
      result = await this.send(reserved, before.prior, signal, () => {
        try {
          signal.throwIfAborted();
          d.repository.transaction(() =>
            verifyConversionDispatch(p, i, ctx, reserved, before, expires),
          );
        } catch (error) {
          stopped = true;
          throw error;
        }
      });
    } catch {
      // Silence does not prove that a market order failed. Resolve by client reference only.
      result = undefined;
    }
    d.repository.transaction(() => {
      const current = p.history(i.accountId).at(-1);
      check(
        current?.hash === reserved.hash && p.key() === reserved.gatewayKey,
        'CONVERSION_CHANGED',
      );
      appendConversion(p, reserved, dispatchResult(reserved.record, before.prior, result, stopped));
    });
    return this.status(
      {
        accountId: i.accountId,
        selectionRevision: i.selectionRevision,
        allowedScopes: i.allowedScopes,
      },
      ctx,
    );
  }
  async reconcile(raw: unknown, ctx: ConversionActor): Promise<ConversionStatus> {
    const i = ConversionLookupSchema.parse(raw);
    const { p } = this;
    const { d } = p;
    const original = d.repository.transaction(() => currentConversion(p, i, ctx));
    const { prior, status: s } = original;
    check(
      prior &&
        s.canQuery &&
        s.revision === i.revision &&
        prior.record.conversionId === i.conversionId,
      'CONVERSION_BUSY',
    );
    const seen = await readConversion(p, prior.record, ctx.signal);
    return d.repository.transaction(() => {
      const current = currentConversion(p, i, ctx);
      check(
        current.prior?.hash === prior.hash &&
          current.status.canQuery &&
          current.readRevision === original.readRevision,
      );
      appendConversion(p, prior, observedConversion(prior.record, seen));
      return currentConversion(p, i, ctx).status;
    });
  }
}
