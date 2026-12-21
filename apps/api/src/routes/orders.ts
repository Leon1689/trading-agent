import {
  PaperHistoryRequestSchema,
  PaperHistoryResultSchema,
} from '../../../../packages/contracts/src/ibkr-history.ts';
import { bindChatAccount } from './chat-context.ts';
import { bindOrderScope } from './order-context.ts';
import { OrderSchema } from '../../../../packages/contracts/src/workbench-views.ts';
import { WheelOrderResourcesSchema } from '../../../../packages/contracts/src/order-resources.ts';
import {
  OrderRecordSchema,
  ReplacementPlanRequestSchema,
} from '../../../../packages/contracts/src/orders.ts';
import type { AccountSelection } from '../../../../packages/contracts/src/account-selection.ts';
import { randomBytes } from 'node:crypto';
import type { Hono } from 'hono';
import {
  CreateOrderDraftSchema,
  EmptyBodySchema,
  HumanChallengeSchema,
  HumanReleaseSchema,
  HumanReleaseResultSchema,
  HumanConfirmSchema,
  HumanReviewResultSchema,
  HumanReviewSchema,
  canRestUntilExpiry,
  matchesReviewedOrder,
  OrderListQuerySchema,
  ResourceIdSchema,
  RevisionBodySchema,
  UpdateOrderDraftSchema,
} from '../../../../packages/contracts/src/api.ts';
import {
  ApiFailure,
  parseResponse,
  parseInput,
  parseQuery,
  readJson,
  success,
  toPublicJson,
} from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { HumanOrderApiPort, OrderApiPort } from '../ports.ts';

interface Challenge {
  readonly selection: AccountSelection;
  readonly accountId: string;
  readonly id: string;
  readonly sessionId: string;
  readonly revision: number;
  readonly expiresAt: number;
  readonly confirmationToken: string;
}

export function registerOrderRoutes(
  app: Hono<ApiEnv>,
  orders: OrderApiPort,
  humanOrders: HumanOrderApiPort,
  requestBytes: number,
  now: () => number,
): void {
  const challenges = new Map<string, Challenge>();
  function invalidate(id: string): void {
    for (const [key, record] of challenges)
      if (record.id === id || record.expiresAt <= now()) challenges.delete(key);
  }
  app.get('/api/order-drafts', async (context) => {
    const bound = bindOrderScope(context);
    return success(
      context,
      bound.list(await orders.list(parseQuery(context, OrderListQuerySchema), bound.human)),
    );
  });
  app.post('/api/order-drafts', async (context) => {
    const bound = bindOrderScope(context);
    const input = await readJson(context, CreateOrderDraftSchema, requestBytes);
    bound.requireAccount(input.fields.accountId);
    return success(context, bound.record(await orders.create(input, bound.human)), 201);
  });
  for (const path of ['/api/order-drafts/:id', '/api/orders/:id'] as const) {
    app.get(path, async (context) => {
      const bound = bindOrderScope(context);
      const id = parseInput(ResourceIdSchema, context.req.param('id'));
      return success(context, bound.record(await orders.get(id, bound.human), id));
    });
  }
  app.post('/api/order-drafts/:id/edit-preview', async (context) => {
    const bound = bindOrderScope(context);
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, UpdateOrderDraftSchema, requestBytes);
    bound.edit(input.fields.accountId, input.clear);
    await bound.before(orders, id);
    bound.current();
    return success(context, bound.comparison(await orders.previewEdit(id, input, bound.human)));
  });
  app.patch('/api/order-drafts/:id', async (context) => {
    const bound = bindOrderScope(context);
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, UpdateOrderDraftSchema, requestBytes);
    bound.edit(input.fields.accountId, input.clear);
    await bound.before(orders, id);
    bound.current();
    invalidate(id);
    return success(context, bound.record(await orders.update(id, input, bound.human), id));
  });
  app.post('/api/order-drafts/:id/preview', async (context) => {
    const bound = bindOrderScope(context);
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, RevisionBodySchema, requestBytes);
    await bound.before(orders, id);
    bound.current();
    invalidate(id);
    return success(
      context,
      bound.record(await orders.prepare(id, input.revision, bound.human), id),
    );
  });
  app.post('/api/order-drafts/:id/discard', async (context) => {
    const bound = bindOrderScope(context);
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, RevisionBodySchema, requestBytes);
    await bound.before(orders, id);
    bound.current();
    invalidate(id);
    return success(
      context,
      bound.record(await orders.discard(id, input.revision, bound.human), id),
    );
  });
  app.post('/api/human/orders/:id/history', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, PaperHistoryRequestSchema, requestBytes);
    const { human, selection } = bindChatAccount(context, input.selection);
    if (!humanOrders.inspectHistory)
      throw new ApiFailure('HISTORY_UNAVAILABLE', '此工作台未启用模拟账户活动核对。', 403);
    const result = parseResponse(
      PaperHistoryResultSchema,
      await humanOrders.inspectHistory(id, input, human),
    );
    human.signal.throwIfAborted();
    context.get('session').accountSelection.requireCurrent(selection, input.selection.accountId);
    return success(context, {
      id,
      revision: input.revision,
      selectionRevision: selection.revision,
      observation: result,
    });
  });
  app.post('/api/orders/:id/refresh', async (context) => {
    const bound = bindOrderScope(context);
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    await readJson(context, EmptyBodySchema, requestBytes);
    await bound.before(orders, id);
    bound.current();
    return success(context, bound.record(await orders.refresh(id, bound.human), id));
  });
  for (const action of ['plan', 'draft'] as const) {
    app.post(`/api/human/orders/:id/replacement/${action}`, async (context) => {
      const id = parseInput(ResourceIdSchema, context.req.param('id'));
      const input =
        action === 'plan'
          ? await readJson(context, ReplacementPlanRequestSchema, requestBytes)
          : await readJson(context, RevisionBodySchema, requestBytes);
      const human = context.get('human');
      const selection = context.get('session').accountSelection;
      const binding = selection.binding();
      const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
      const source = OrderRecordSchema.parse(await orders.get(id, scoped));
      scoped.signal.throwIfAborted();
      selection.requireCurrent(binding.selection, source.fields.accountId);
      invalidate(id);
      const result = OrderRecordSchema.parse(
        action === 'plan'
          ? await humanOrders.planReplacement(id, ReplacementPlanRequestSchema.parse(input), scoped)
          : await humanOrders.createReplacement(id, input.revision, scoped),
      );
      scoped.signal.throwIfAborted();
      selection.requireCurrent(binding.selection, result.fields.accountId);
      if (
        (action === 'plan' && result.id !== id) ||
        (action === 'draft' && result.replacementOrigin?.sourceOrderId !== id)
      )
        throw new ApiFailure('INVALID_RESPONSE', 'Replacement source did not match.', 502);
      return success(context, result);
    });
  }
  app.post('/api/human/order-drafts/:id/resources', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, RevisionBodySchema, requestBytes);
    const human = context.get('human');
    const selection = context.get('session').accountSelection;
    const binding = selection.binding();
    const scopedHuman = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    scopedHuman.signal.throwIfAborted();
    const result = WheelOrderResourcesSchema.safeParse(
      await humanOrders.resources(id, input.revision, scopedHuman),
    );
    scopedHuman.signal.throwIfAborted();
    if (!result.success || result.data.id !== id || result.data.revision !== input.revision)
      throw new ApiFailure(
        'INVALID_RESPONSE',
        'The local order resources did not match this draft.',
        502,
      );
    selection.requireCurrent(binding.selection, result.data.accountId);
    return success(context, result.data);
  });
  app.post('/api/human/order-drafts/:id/challenge', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, HumanReviewSchema, requestBytes);
    const human = context.get('human');
    const selection = context.get('session').accountSelection;
    const binding = selection.binding();
    const scopedHuman = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    const source = parseResponse(OrderSchema, toPublicJson(await orders.get(id, scopedHuman)));
    selection.requireCurrent(binding.selection, source.fields.accountId);
    scopedHuman.signal.throwIfAborted();
    if (source.id !== id)
      throw new ApiFailure('INVALID_RESPONSE', 'The returned order differs from the request.', 502);
    if (source.revision !== input.revision)
      throw new ApiFailure('VERSION_CONFLICT', 'Order changed. Refresh before review.', 409);
    invalidate(id);
    if (challenges.size >= 100)
      throw new ApiFailure('CHALLENGE_LIMIT', 'Too many pending confirmations.', 429);
    const result = HumanReviewResultSchema.safeParse(
      await humanOrders.review(id, input, scopedHuman),
    );
    human.signal.throwIfAborted();
    if (
      !result.success ||
      result.data.confirmAction !== input.action ||
      !matchesReviewedOrder(source, result.data)
    ) {
      throw new ApiFailure(
        'INVALID_RESPONSE',
        'The review did not return a valid paper-order confirmation.',
        502,
      );
    }
    const review = result.data;
    selection.requireCurrent(binding.selection, review.fields.accountId);
    const expiresAt = Math.min(
      Date.parse(review.confirmationExpiresAt),
      now() + 120_000,
      context.get('session').expiresAt,
    );
    if (expiresAt <= now())
      throw new ApiFailure(
        'STALE_PREVIEW',
        'The review expired before it could be displayed.',
        409,
      );
    const challengeId = randomBytes(32).toString('base64url');
    const data = parseResponse(HumanChallengeSchema, {
      triggerScope: {
        orderType: 'LIMIT',
        maxLegs: 1,
        brokerTriggers: 'NONE',
        automaticOrders: 0,
        canRestUntilExpiry: canRestUntilExpiry(review.confirmAction),
      },
      id,
      revision: review.revision,
      action: review.confirmAction,
      challengeId,
      expiresAt: new Date(expiresAt).toISOString(),
      order: toPublicJson(review),
    });
    challenges.set(challengeId, {
      selection: binding.selection,
      accountId: review.fields.accountId,
      id,
      sessionId: human.humanSessionId,
      revision: review.revision,
      expiresAt,
      confirmationToken: review.confirmationToken,
    });
    // The opaque browser challenge exists only on this human endpoint, never in task DTOs.
    return context.json({ ok: true, data, traceId: context.get('traceId') });
  });
  function takeChallenge(
    id: string,
    revision: number,
    challengeId: string,
    sessionId: string,
    release = false,
  ): Challenge {
    const record = challenges.get(challengeId);
    if (
      !record ||
      record.id !== id ||
      record.sessionId !== sessionId ||
      record.revision !== revision
    ) {
      throw new ApiFailure(
        'CONFIRMATION_REQUIRED',
        'A matching confirmation from this browser session is required.',
        403,
      );
    }
    // Remove the opaque handle before awaiting either action, even if the write fails.
    challenges.delete(challengeId);
    if (!release && record.expiresAt <= now())
      throw new ApiFailure('CONFIRMATION_REQUIRED', 'The confirmation has expired.', 403);
    return record;
  }
  app.post('/api/human/order-drafts/:id/release', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, HumanReleaseSchema, requestBytes);
    const human = context.get('human');
    const record = takeChallenge(id, input.revision, input.challengeId, human.humanSessionId, true);
    const selection = context.get('session').accountSelection;
    selection.requireCurrent(record.selection, record.accountId);
    const binding = selection.binding();
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    scoped.signal.throwIfAborted();
    const released = parseResponse(
      HumanReleaseResultSchema,
      await humanOrders.release(
        id,
        { revision: record.revision, confirmationToken: record.confirmationToken },
        scoped,
      ),
    );
    scoped.signal.throwIfAborted();
    selection.requireCurrent(record.selection, record.accountId);
    if (released.id !== id || released.revision !== record.revision + 1)
      throw new ApiFailure('INVALID_RESPONSE', 'Release did not match the frozen review.', 502);
    return success(context, released);
  });
  app.post('/api/human/order-drafts/:id/confirm', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, HumanConfirmSchema, requestBytes);
    const human = context.get('human');
    const record = takeChallenge(id, input.revision, input.challengeId, human.humanSessionId);
    const selection = context.get('session').accountSelection;
    selection.requireCurrent(record.selection, record.accountId);
    const binding = selection.binding();
    const scopedHuman = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    scopedHuman.signal.throwIfAborted();
    return success(
      context,
      await humanOrders.confirm(
        id,
        { revision: record.revision, confirmationToken: record.confirmationToken },
        scopedHuman,
      ),
    );
  });
}
