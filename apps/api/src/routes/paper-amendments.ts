import type { Hono } from 'hono';
import {
  AmendmentReviewRequestSchema,
  AmendmentConfirmSchema,
  AmendmentRequestSchema,
  AmendmentReleaseSchema,
  AmendmentStatusSchema,
  AmendmentReleaseResultSchema,
  AmendmentChallengeSchema,
} from '../../../../packages/contracts/src/paper-amendment.ts';
import type { ApiEnv } from '../http.ts';
import { ApiFailure, readJson, success } from '../http.ts';
import type { PaperAmendmentApiPort } from '../ports.ts';
import { bindHumanSelection } from './human-selection.ts';
function matches(value: boolean): void {
  if (!value) throw new ApiFailure('INVALID_RESPONSE', '模拟改单响应与请求不符。', 502);
}
export function registerAmendments(
  app: Hono<ApiEnv>,
  port: PaperAmendmentApiPort,
  bytes: number,
): void {
  app.post('/api/human/amendments/status', async (ctx) => {
    const input = await readJson(ctx, AmendmentRequestSchema, bytes);
    const { human, check } = bindHumanSelection(ctx, input);
    const data = AmendmentStatusSchema.parse(port.status(input, human));
    check(data);
    matches(input.orderId === data.orderId && input.revision === data.revision);
    return success(ctx, data);
  });
  app.post('/api/human/amendments/review', async (ctx) => {
    const input = await readJson(ctx, AmendmentReviewRequestSchema, bytes);
    const { human, check } = bindHumanSelection(ctx, input);
    const data = AmendmentChallengeSchema.parse(await port.review(input, human));
    check(data);
    matches(
      data.orderId === input.orderId &&
        data.revision === input.revision &&
        data.action === input.action &&
        (input.action !== 'MODIFY' || data.basis.terms.targetLimit === input.targetLimit),
    );
    return ctx.json({ ok: true, data, traceId: ctx.get('traceId') }, 200, {
      'cache-control': 'no-store',
    });
  });
  app.post('/api/human/amendments/confirm', async (ctx) => {
    const input = await readJson(ctx, AmendmentConfirmSchema, bytes);
    const { human, check } = bindHumanSelection(ctx, input);
    const data = AmendmentStatusSchema.parse(await port.confirm(input, human));
    check(data);
    matches(
      data.orderId === input.orderId && data.revision === input.revision + 2 && !!data.amendment,
    );
    return success(ctx, data);
  });
  app.post('/api/human/amendments/release', async (ctx) => {
    const input = await readJson(ctx, AmendmentReleaseSchema, bytes);
    const { human, check } = bindHumanSelection(ctx, input);
    const data = AmendmentReleaseResultSchema.parse(port.release(input, human));
    check(data);
    matches(data.orderId === input.orderId && data.revision === input.revision);
    return success(ctx, data);
  });
  app.post('/api/human/amendments/reconcile', async (ctx) => {
    const input = await readJson(ctx, AmendmentRequestSchema, bytes);
    const { human, check } = bindHumanSelection(ctx, input);
    const data = AmendmentStatusSchema.parse(await port.reconcile(input, human));
    check(data);
    matches(
      data.orderId === input.orderId && data.revision === input.revision + 1 && !!data.amendment,
    );
    return success(ctx, data);
  });
}
