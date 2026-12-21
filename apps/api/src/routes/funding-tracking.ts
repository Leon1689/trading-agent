import type { Hono } from 'hono';
import {
  matchesProtectionOffer,
  TrackingStatusRequestSchema,
  TrackingStatusSchema,
  TrackingReviewRequestSchema,
  TrackingChallengeSchema,
  TrackingConfirmSchema,
  TrackingReleaseSchema,
  TrackingReleaseResultSchema,
} from '../../../../packages/contracts/src/funding-tracking.ts';
import type { ApiEnv } from '../http.ts';
import { success, readJson, ApiFailure } from '../http.ts';
import type { FundingTrackingApiPort } from '../ports.ts';

import { bindHumanSelection as bind } from './human-selection.ts';
export function registerFundingTrackingRoutes(
  app: Hono<ApiEnv>,
  port: FundingTrackingApiPort,
  bytes: number,
): void {
  app.post('/api/human/funding/status', async (ctx) => {
    const input = await readJson(ctx, TrackingStatusRequestSchema, bytes);
    const { human, check } = bind(ctx, input);
    const data = TrackingStatusSchema.parse(await port.status(input, human));
    check(data);
    if (input.useProtection && !matchesProtectionOffer(data, input.useProtection))
      throw new ApiFailure('INVALID_RESPONSE', '账户保护快照与本次选择不一致。', 502);
    return success(ctx, data);
  });
  app.post('/api/human/funding/review', async (ctx) => {
    const input = await readJson(ctx, TrackingReviewRequestSchema, bytes);
    const { human, check } = bind(ctx, input);
    const data = TrackingChallengeSchema.parse(port.review(input, human));
    check(data);
    const d = data.decision;
    if (
      d.planId !== input.planId ||
      d.planRevision !== input.planRevision ||
      d.trackingRevision !== input.trackingRevision ||
      (input.action === 'PAUSE'
        ? d.action !== 'PAUSE'
        : d.action === 'PAUSE' ||
          input.capitalMinor !== d.capitalMinor ||
          d.observation?.snapshotId !== input.snapshotId)
    )
      throw new ApiFailure('INVALID_RESPONSE', '资金核对与本次请求不一致。', 502);
    // Only this human response exposes the opaque, short-lived challenge.
    return ctx.json({ ok: true, data, traceId: ctx.get('traceId') }, 200, {
      'cache-control': 'no-store',
    });
  });
  app.post('/api/human/funding/confirm', async (ctx) => {
    const input = await readJson(ctx, TrackingConfirmSchema, bytes);
    const { human, check } = bind(ctx, input);
    const data = TrackingStatusSchema.parse(port.confirm(input, human));
    check(data);
    return success(ctx, data);
  });
  app.post('/api/human/funding/release', async (ctx) => {
    const input = await readJson(ctx, TrackingReleaseSchema, bytes);
    const { human, check } = bind(ctx, input);
    const data = TrackingReleaseResultSchema.parse(port.release(input, human));
    check(data);
    return success(ctx, data);
  });
}
