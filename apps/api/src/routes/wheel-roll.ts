import type { Hono } from 'hono';
import {
  WheelRollCashInputSchema,
  WheelRollCashReportSchema,
} from '../../../../packages/contracts/src/wheel-roll-cash.ts';
import {
  WheelRollCreateSchema,
  WheelRollReadSchema,
  WheelRollReviewSchema,
  WheelRollViewSchema,
  WheelRollListSchema,
} from '../../../../packages/contracts/src/wheel-roll.ts';
import { ResourceIdSchema } from '../../../../packages/contracts/src/api.ts';
import { parseInput, parseQuery, parseResponse, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { WheelRollApiPort } from '../ports.ts';

export function registerWheelRollRoutes(
  app: Hono<ApiEnv>,
  rolls: WheelRollApiPort,
  requestBytes: number,
): void {
  app.post('/api/human/wheel-rolls/:id/execution-cash', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, WheelRollCashInputSchema, requestBytes);
    const selection = context.get('session').accountSelection;
    const binding = selection.binding();
    selection.requireCurrent(binding.selection, input.accountId);
    const human = context.get('human');
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    const result = parseResponse(WheelRollCashReportSchema, await rolls.cash(id, input, scoped));
    scoped.signal.throwIfAborted();
    selection.requireCurrent(binding.selection, input.accountId);
    return success(context, result);
  });
  app.get('/api/human/wheel-rolls', async (context) => {
    const input = parseQuery(context, WheelRollReadSchema);
    const selection = context.get('session').accountSelection;
    const binding = selection.binding();
    selection.requireCurrent(binding.selection, input.accountId);
    const human = context.get('human');
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    const result = WheelRollListSchema.parse(await rolls.list(input.accountId, scoped));
    scoped.signal.throwIfAborted();
    selection.requireCurrent(binding.selection, input.accountId);
    return success(context, result);
  });
  app.post('/api/human/wheel-rolls', async (context) => {
    const input = await readJson(context, WheelRollCreateSchema, requestBytes);
    const selection = context.get('session').accountSelection;
    const binding = selection.binding();
    selection.requireCurrent(binding.selection, input.accountId);
    const human = context.get('human');
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    const result = WheelRollViewSchema.parse(await rolls.create(input, scoped));
    scoped.signal.throwIfAborted();
    selection.requireCurrent(binding.selection, input.accountId);
    return success(context, result, 201);
  });
  app.post('/api/human/wheel-rolls/:id/recheck', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, WheelRollReviewSchema, requestBytes);
    const selection = context.get('session').accountSelection;
    const binding = selection.binding();
    selection.requireCurrent(binding.selection, input.accountId);
    const human = context.get('human');
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    const result = WheelRollViewSchema.parse(await rolls.recheck(id, input, scoped));
    scoped.signal.throwIfAborted();
    selection.requireCurrent(binding.selection, input.accountId);
    return success(context, result);
  });
}
