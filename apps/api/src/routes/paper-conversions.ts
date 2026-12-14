import type { Hono } from 'hono';
import {
  ConversionRequestSchema,
  ConversionReviewRequestSchema,
  ConversionConfirmSchema,
  ConversionReleaseSchema,
  ConversionLookupSchema,
  ConversionStatusSchema,
  ConversionChallengeSchema,
  ConversionReleasedSchema,
} from '../../../../packages/contracts/src/paper-conversion.ts';
import type { ApiEnv } from '../http.ts';
import { ApiFailure, readJson, success } from '../http.ts';
import type { PaperConversionApiPort } from '../ports.ts';
import { bindHumanSelection } from './human-selection.ts';
function matches(value: boolean): void {
  if (!value) throw new ApiFailure('INVALID_RESPONSE', '换汇响应与当前核对不符。', 502);
}
export function registerPaperConversions(
  app: Hono<ApiEnv>,
  port: PaperConversionApiPort,
  bytes: number,
): void {
  app.post('/api/human/conversions/status', async (ctx) => {
    const i = await readJson(ctx, ConversionRequestSchema, bytes);
    const { human, check } = bindHumanSelection(ctx, i);
    const data = ConversionStatusSchema.parse(port.status(i, human));
    check(data);
    return success(ctx, data);
  });
  app.post('/api/human/conversions/review', async (ctx) => {
    const i = await readJson(ctx, ConversionReviewRequestSchema, bytes);
    const { human, check } = bindHumanSelection(ctx, i);
    const data = ConversionChallengeSchema.parse(await port.review(i, human));
    check(data);
    const terms = data.basis.estimate.instrument;
    matches(
      i.revision === data.revision &&
        i.action === data.action &&
        (i.action === 'CONVERT'
          ? terms.target === i.target && terms.debitMinor === i.debitMinor
          : data.conversionId === i.conversionId),
    );
    return ctx.json({ ok: true, data, traceId: ctx.get('traceId') }, 200, {
      'cache-control': 'no-store',
    });
  });
  app.post('/api/human/conversions/confirm', async (ctx) => {
    const i = await readJson(ctx, ConversionConfirmSchema, bytes);
    const { human, check } = bindHumanSelection(ctx, i);
    const data = ConversionStatusSchema.parse(await port.confirm(i, human));
    check(data);
    matches(data.revision === i.revision + 2 && !!data.latest);
    return success(ctx, data);
  });
  app.post('/api/human/conversions/release', async (ctx) => {
    const i = await readJson(ctx, ConversionReleaseSchema, bytes);
    const { human, check } = bindHumanSelection(ctx, i);
    const data = ConversionReleasedSchema.parse(port.release(i, human));
    check(data);
    matches(data.revision === i.revision);
    return success(ctx, data);
  });
  app.post('/api/human/conversions/reconcile', async (ctx) => {
    const i = await readJson(ctx, ConversionLookupSchema, bytes);
    const { human, check } = bindHumanSelection(ctx, i);
    const data = ConversionStatusSchema.parse(await port.reconcile(i, human));
    check(data);
    matches(data.revision === i.revision + 1 && data.latest?.conversionId === i.conversionId);
    return success(ctx, data);
  });
}
