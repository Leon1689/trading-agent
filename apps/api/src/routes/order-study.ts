import type { Hono } from 'hono';
import {
  OrderStudyCreateSchema,
  OrderStudyCheckSchema,
  OrderStudyListInputSchema,
  OrderStudyCancelSchema,
  OrderStudyViewSchema,
  OrderStudyPageSchema,
} from '../../../../packages/contracts/src/order-study.ts';
import { ApiFailure, parseResponse, readJson, success, type ApiEnv } from '../http.ts';
import type { OrderStudyApiPort } from '../ports.ts';
export function registerOrderStudyRoutes(
  app: Hono<ApiEnv>,
  port: OrderStudyApiPort,
  requestBytes: number,
): void {
  app.post('/api/human/order-studies/query', async (c) => {
    const session = c.get('session').accountSelection;
    const binding = session.binding();
    const input = await readJson(c, OrderStudyListInputSchema, requestBytes);
    session.requireCurrent(binding.selection, input.accountId);
    const human = c.get('human');
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    scoped.signal.throwIfAborted();
    const result = parseResponse(OrderStudyPageSchema, await port.query(input, scoped));
    scoped.signal.throwIfAborted();
    session.requireCurrent(binding.selection, input.accountId);
    if (result.accountId !== input.accountId || result.offset !== input.offset)
      throw new ApiFailure('INVALID_RESPONSE', 'The study did not match this request.', 502);
    return success(c, result);
  });
  app.post('/api/human/order-studies/create', async (c) => {
    const session = c.get('session').accountSelection;
    const binding = session.binding();
    const input = await readJson(c, OrderStudyCreateSchema, requestBytes);
    session.requireCurrent(binding.selection, input.accountId);
    const human = c.get('human');
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    scoped.signal.throwIfAborted();
    const result = parseResponse(OrderStudyViewSchema, await port.create(input, scoped));
    scoped.signal.throwIfAborted();
    session.requireCurrent(binding.selection, input.accountId);
    if (
      result.record.spec.accountId !== input.accountId ||
      JSON.stringify(result.record.spec) !== JSON.stringify(input.spec)
    )
      throw new ApiFailure('INVALID_RESPONSE', 'The study did not match this request.', 502);
    return success(c, result);
  });
  app.post('/api/human/order-studies/check', async (c) => {
    const session = c.get('session').accountSelection;
    const binding = session.binding();
    const input = await readJson(c, OrderStudyCheckSchema, requestBytes);
    session.requireCurrent(binding.selection, input.accountId);
    const human = c.get('human');
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    scoped.signal.throwIfAborted();
    const result = parseResponse(OrderStudyViewSchema, await port.check(input, scoped));
    scoped.signal.throwIfAborted();
    session.requireCurrent(binding.selection, input.accountId);
    if (result.record.spec.accountId !== input.accountId || result.record.id !== input.id)
      throw new ApiFailure('INVALID_RESPONSE', 'The study did not match this request.', 502);
    return success(c, result);
  });
  app.post('/api/human/order-studies/cancel', async (c) => {
    const session = c.get('session').accountSelection;
    const binding = session.binding();
    const input = await readJson(c, OrderStudyCancelSchema, requestBytes);
    session.requireCurrent(binding.selection, input.accountId);
    const human = c.get('human');
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    scoped.signal.throwIfAborted();
    const result = parseResponse(OrderStudyViewSchema, await port.cancel(input, scoped));
    scoped.signal.throwIfAborted();
    session.requireCurrent(binding.selection, input.accountId);
    if (result.record.spec.accountId !== input.accountId || result.record.id !== input.id)
      throw new ApiFailure('INVALID_RESPONSE', 'The study did not match this request.', 502);
    return success(c, result);
  });
}
