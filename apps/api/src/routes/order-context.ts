import type { Context } from 'hono';
import { OrderSchema, InboxSchema } from '../../../../packages/contracts/src/workbench-views.ts';
import type { Order } from '../../../../packages/contracts/src/workbench-views.ts';
import { OrderEditPreviewSchema } from '../../../../packages/contracts/src/orders.ts';
import type { ApiEnv } from '../http.ts';
import { parseResponse, toPublicJson, ApiFailure } from '../http.ts';
import type { HumanRequestContext, OrderApiPort } from '../ports.ts';
import { bindChatAccount } from './chat-context.ts';

interface OrderScope {
  human: HumanRequestContext;
  current(): void;
  requireAccount(id: string | undefined): void;
  record(value: unknown, id?: string): unknown;
  before(orders: OrderApiPort, id: string): Promise<void>;
  list(value: unknown): unknown;
  inbox(value: unknown): unknown;
  edit(account: string | undefined, clear: readonly string[]): void;
  comparison(value: unknown): unknown;
}
/** The same browser selection must cover the initial record, work and response.
 * Unbound sessions keep the existing list of drafts awaiting assignment. */
export function bindOrderScope(c: Context<ApiEnv>): OrderScope {
  const { human, selection } = bindChatAccount(c);
  const active = selection.accountId;
  function current(): void {
    c.get('session').accountSelection.requireCurrent(selection);
    human.signal.throwIfAborted();
  }
  function requireAccount(id: string | undefined): void {
    current();
    if (active !== null && id !== active)
      throw new ApiFailure(
        'ACCOUNT_SELECTION_MISMATCH',
        '订单不属于当前选定账户，请先切换账户并重新核对。',
        403,
      );
  }
  function visible(row: Order): boolean {
    return active === null || row.fields.accountId === active;
  }
  function record(value: unknown, id?: string): unknown {
    current();
    if (active === null) return value;
    const item = parseResponse(OrderSchema, toPublicJson(value));
    if (id !== undefined && item.id !== id)
      throw new ApiFailure('INVALID_RESPONSE', 'The returned order differs from the request.', 502);
    requireAccount(item.fields.accountId);
    return item;
  }
  async function before(orders: OrderApiPort, id: string): Promise<void> {
    current();
    if (active !== null) record(await orders.get(id, human), id);
  }
  function list(value: unknown): unknown {
    current();
    if (active === null) return value;
    return parseResponse(OrderSchema.array(), toPublicJson(value)).filter(visible);
  }
  function inbox(value: unknown): unknown {
    current();
    if (active === null) return value;
    const data = parseResponse(InboxSchema, toPublicJson(value));
    return { ...data, orders: data.orders.filter(visible) };
  }
  function edit(account: string | undefined, clear: readonly string[]): void {
    current();
    if (account !== undefined || clear.includes('accountId'))
      requireAccount(clear.includes('accountId') ? undefined : account);
  }
  function comparison(value: unknown): unknown {
    current();
    if (active === null) return value;
    const data = parseResponse(OrderEditPreviewSchema, toPublicJson(value));
    requireAccount(data.before.accountId);
    requireAccount(data.after.accountId);
    return data;
  }
  return { human, current, requireAccount, record, before, list, inbox, edit, comparison };
}
