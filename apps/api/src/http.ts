import { routePath } from 'hono/route';
import { decodeWireJson } from '../../../packages/contracts/src/wire-json.ts';
import type { HumanAccountSelection } from '../../../packages/application/src/account-selection.ts';
import { randomUUID } from 'node:crypto';
import { responseContracts } from './response-contracts.ts';
import type { Context } from 'hono';
import { z } from 'zod';
import { JsonValueSchema } from '../../../packages/contracts/src/api.ts';
import type { JsonValue } from '../../../packages/contracts/src/api.ts';
import type { HumanRequestContext } from './ports.ts';

export interface ApiSession {
  readonly accountSelection: HumanAccountSelection;
  readonly id: string;
  readonly csrf: string;
  readonly expiresAt: number;
  readonly controller: AbortController;
}
export interface ApiEnv {
  Variables: {
    traceId: string;
    requestTaskId: string;
    session: ApiSession;
    human: HumanRequestContext;
  };
}
export class ApiFailure extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'ApiFailure';
    this.code = code;
    this.status = status;
  }
}
const responseHeaders = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};
const privateFields =
  /^(?:approval|confirmationToken|tokenHash|nonceDigest|password|apiKey|api_key|authorization|accessToken|refreshToken|secret|csrfToken|humanSessionId|challengeId)$/i;

/** Migration DTO boundary: project known secret fields out before JSON validation. */
function publicData(value: unknown, depth = 0): unknown {
  if (depth > 64)
    throw new ApiFailure('INVALID_RESPONSE', 'Response exceeds the supported depth.', 502);
  if (Array.isArray(value)) return value.map((item) => publicData(item, depth + 1));
  if (value !== null && typeof value === 'object') {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null)
      throw new ApiFailure('INVALID_RESPONSE', 'The service returned a non-JSON object.', 502);
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key, entry]) => !privateFields.test(key) && entry !== undefined)
        .map(([key, entry]) => [key, publicData(entry, depth + 1)]),
    );
  }
  return value;
}
export function toPublicJson(value: unknown): JsonValue {
  const parsed = JsonValueSchema.safeParse(publicData(value));
  if (!parsed.success)
    throw new ApiFailure('INVALID_RESPONSE', 'The service returned an invalid response.', 502);
  return parsed.data;
}
const identifiedPaths = new Set([
  '/api/chats/:id',
  '/api/chats/:id/messages',
  '/api/chats/:id/cancel',
  '/api/chats/:id/recover',
  '/api/chats/:id/trash',
  '/api/chats/:id/restore',
  '/api/inbox/:id/read',
  '/api/inbox/notices/:id/restore',
  '/api/files/:id',
  '/api/portfolios/:id',
  '/api/backtests/:id',
  '/api/order-drafts/:id',
  '/api/orders/:id',
  '/api/order-drafts/:id/edit-preview',
  '/api/order-drafts/:id/preview',
  '/api/order-drafts/:id/discard',
  '/api/orders/:id/refresh',
  '/api/human/orders/:id/history',
  '/api/human/order-drafts/:id/release',
  '/api/human/order-drafts/:id/confirm',
  '/api/human/local-paper/:id/confirm',
  '/api/human/local-paper/:id/cancel',
  '/api/shares/:id/revoke',
  '/api/watchlist/:id/remove',
  '/api/monitoring/alerts/:id',
  '/api/monitoring/jobs/:id',
  '/api/monitoring/jobs/:id/run',
  '/api/monitoring/orders/:id',
]);
export function success(context: Context<ApiEnv>, data: unknown, status = 200): Response {
  context.get('human').signal.throwIfAborted();
  const method = context.req.method === 'HEAD' ? 'GET' : context.req.method;
  const path = routePath(context);
  const schema = responseContracts.get(method + ' ' + path);
  if (!schema) throw new ApiFailure('INVALID_RESPONSE', 'Missing response contract.', 502);
  const view = toPublicJson(data);
  parseResponse(schema, view);
  const id = context.req.param('id');
  if (id && view && typeof view === 'object' && !Array.isArray(view)) {
    if (
      path.startsWith('/api/chats/:id/turns') &&
      path !== '/api/chats/:id/turns' &&
      (view.chatId !== id ||
        (context.req.param('turnId') && view.turnId !== context.req.param('turnId')))
    )
      throw new ApiFailure(
        'INVALID_RESPONSE',
        'The returned turn does not belong to the request.',
        502,
      );
    if (path === '/api/chats/:id/turns' && method === 'POST' && view.chatId !== id)
      throw new ApiFailure(
        'INVALID_RESPONSE',
        'The new turn does not belong to this conversation.',
        502,
      );
    if (identifiedPaths.has(path) && view.id !== id)
      throw new ApiFailure(
        'INVALID_RESPONSE',
        'The returned resource identity differs from the request.',
        502,
      );
  }
  if (
    path === '/api/positions/brief' &&
    (!view ||
      typeof view !== 'object' ||
      Array.isArray(view) ||
      view.task !== 'prepare_portfolio_brief')
  )
    throw new ApiFailure('INVALID_RESPONSE', 'Unexpected positions report.', 502);
  return Response.json(
    { ok: true, data: view, traceId: context.get('traceId') },
    { status, headers: responseHeaders },
  );
}
export function parseInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    throw new ApiFailure('VALIDATION_FAILED', 'Input does not match the endpoint contract.');
  return parsed.data;
}
/** Validate a service result without exposing schema details or misclassifying it as user input. */
export function parseResponse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new ApiFailure('INVALID_RESPONSE', 'The service returned an invalid response.', 502);
  return result.data;
}
export function parseQuery<T>(context: Context<ApiEnv>, schema: z.ZodType<T>): T {
  const params = new URL(context.req.url).searchParams;
  const seen = new Set<string>();
  for (const key of params.keys()) {
    if (seen.has(key))
      throw new ApiFailure('VALIDATION_FAILED', 'Duplicate query parameters are not supported.');
    seen.add(key);
  }
  return parseInput(schema, Object.fromEntries(params));
}
export async function readJson<T>(
  context: Context<ApiEnv>,
  schema: z.ZodType<T>,
  limit: number,
  revive?: Parameters<typeof decodeWireJson>[1],
): Promise<T> {
  const request = context.req.raw;
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) {
    throw new ApiFailure('BODY_TOO_LARGE', 'Request exceeds the configured byte limit.', 413);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ApiFailure('INVALID_JSON', 'A JSON body is required.');
  const signal = context.get('human').signal;
  const cancelRead = (): void => {
    void reader.cancel(signal.reason).catch(() => undefined);
  };
  signal.addEventListener('abort', cancelRead, { once: true });
  if (signal.aborted) cancelRead();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > limit) {
        void reader.cancel().catch(() => undefined);
        throw new ApiFailure('BODY_TOO_LARGE', 'Request exceeds the configured byte limit.', 413);
      }
      chunks.push(chunk.value);
    }
  } finally {
    signal.removeEventListener('abort', cancelRead);
    reader.releaseLock();
  }
  let value: unknown;
  try {
    value = decodeWireJson(Buffer.concat(chunks), revive);
  } catch (error) {
    if (revive && error instanceof RangeError)
      throw new ApiFailure('VALIDATION_FAILED', 'A JSON number cannot be preserved exactly.');
    throw new ApiFailure('INVALID_JSON', 'The request body must contain valid UTF-8 JSON.');
  }
  signal.throwIfAborted();
  return parseInput(schema, value);
}
const messages: Readonly<Record<string, string>> = {
  PUSH_NOTICE_MISSING: 'The notification is no longer available.',
  PUSH_BUSY: 'Another delivery is underway. Check the local record first.',
  PUSH_REVIEW_EXPIRED:
    'The notification, review or session changed. Inspect the current record before continuing.',
  PUSH_RECORD_INVALID: 'Unable to verify the saved delivery record. Do not resend.',
  BINDING_INVALID: '账户归属记录身份或内容不一致。请保留原记录并核对；未自动修复账本或归属。',
  EXECUTION_RESOLUTION_STALE:
    '裁决预览、报告或成交证据已变化、已使用或不属于当前会话；请重新生成报告并预览。',
  EXECUTION_RESOLUTION_INVALID: '请选择该成交冲突中的已有原始版本；撤销仅用于已有选择。',
  EXECUTION_RESOLUTION_CORRUPT: '裁决或原始证据记录不一致，请保留数据并核对，未更改账本或订单。',
  PI_UNCONFIGURED: 'Configure a model before starting a conversation.',
  DATA_UNAVAILABLE: 'The requested data source is unavailable.',
  EXECUTION_DISABLED: 'IBKR paper execution is not configured; no order was submitted.',
  PAPER_ONLY: 'Only explicitly configured IBKR paper accounts are supported.',
  ACCOUNT_SELECTION_CHANGED: '账户选择已变化，请刷新并重新核对确认卡。',
  BUDGET_BLOCKED: '请核对账户额度、暂停状态及提交频率。',
  BUDGET_PROTECTION_CHANGE: '重置或移除保护须先暂停并单独确认。',
  BUDGET_PROTECTION_SOURCE: '请核对独立只读权限和账户模拟环境。',
  BUDGET_EVIDENCE_CHANGED: '账户复核已变化，请重新核对。',
  BUDGET_POLICY_CHANGED: '账户额度已变化，请刷新并重新核对。',
  ACCOUNT_RESOURCES_CHANGED:
    '核对后账户订单或成交状态已变化；原确认卡不能继续使用。请刷新现金、股份与全部义务，再重新核对。',
  ACCOUNT_RESOURCE_IDENTITY: '账户订单身份冲突，请先核对记录。未提交订单。',
  ACCOUNT_RESOURCE_LIMIT: '账户订单历史超出核对上限，未截断数据或提交订单。',
  LEDGER_DELIVERY_BINDING: '账本账户归属、币种或版本未核对，请刷新并重新关联；未保存交割。',
  LEDGER_DELIVERY_CONFLICT: '交割预览或账本版本已改变，请重新预览；未重复入账。',
  LEDGER_DELIVERY_BLOCKED:
    '交割未保存，请核对日期、唯一事件来源、股票批次成本、费用和标准交割乘数。',
  BROKER_CONNECTION_SCOPE: '请本人单独允许查看和管理IBKR只读连接。',
  BROKER_CONNECTION_CHANGED: '只读连接或配置已改变，旧请求结果已丢弃；请刷新状态再试。',
  BROKER_CONNECTION_UNCONFIGURED: '请先配置IBKR只读来源和账户白名单；本页不会读取或修改凭据。',
  BROKER_CONNECTION_IDENTITY: '未核对到有效的白名单账户；连接状态未改变。',
  BROKER_CONNECTION_INVALID: '只读连接记录或账户白名单无效，请保留原数据并核对。',
  BROKER_READ_DISCONNECTED: 'IBKR只读连接已断开，请本人在设置中重新连接。',
  PERSONAL_DATA_PREVIEW_STALE: '个人数据或预览已改变、过期或使用，请重新预览后确认。',
  PERSONAL_DATA_INVALID: '个人数据记录无效，请保留原数据并核对；未清除内容。',
  MEMORY_SCOPE_REQUIRED: '请单独允许读取私人研究偏好后再继续。',
  ACCOUNT_SELECTION_MISMATCH: '订单不属于当前选定账户，请先切换账户并重新核对。',
  ACCOUNT_SELECTION_UNAVAILABLE: '账户列表无法核对，未改变选择。请恢复连接后重试。',
  ACCOUNT_SELECTION_DENIED: '账户不在当前已授权列表中。',
  ACCOUNT_SELECTION_EXHAUSTED: '请重新认证浏览器会话。',
  INVALID_ACCOUNT_SELECTION: '账户选择输入无效。',
  VERSION_CONFLICT: 'The record changed. Refresh before continuing.',
  INTENT_STATE: 'The order changed or does not permit this action. Refresh its current state.',
  PREVIEW_EXPIRED: 'The preview expired. Prepare and review it again.',
  CONFIRMATION_REQUIRED: 'A valid human confirmation for this version is required.',
  WHEEL_BLOCKED: 'Wheel constraints have not passed; submission remains blocked.',
  WHEEL_EVIDENCE_REQUIRED: 'Human-reconciled Wheel evidence is required.',
  WHEEL_PREVIEW_FEES:
    '预览费用缺少可核对的美元口径，或预计总费用低于预览。请核实后重新生成确认卡。',
  WHEEL_COMMITMENT_CONFLICT:
    '已有 Wheel 义务可能占用本次所需的股份或现金。请核对持仓、挂单、已结算资金与费用。',
  WHEEL_SNAPSHOT_INCOMPLETE:
    '固定账户快照还有未核实的持仓、订单、来源或资金。请在持仓简报刷新并核对。',
  WHEEL_SNAPSHOT_CHANGED: '请重新读取并核对本账户最新固定快照，旧的确认材料不能继续使用。',
  WHEEL_SNAPSHOT_MISMATCH:
    '请核对快照时点、资源编号、已有义务、股数和已结算现金。人工材料与快照不一致。',
  WHEEL_ORDER_RESOURCES:
    '本地订单占用尚未核对：请读取活动订单，逐笔关联足量的已有义务或股份预留，并刷新早于成交观测的账户证据。现金支出未明时请先核对；未提交订单。',
  WHEEL_ORDER_REQUIRED: '本地占用清单用于卖出开仓期权，请核对当前草案。',
  CONTRIBUTION_DAILY:
    'Daily evidence does not reconcile with the snapshot, fills, cash or P&L. No new version was created.',
  CHAT_BUSY: 'The conversation already has an active turn.',
  HISTORY_SCOPE_REQUIRED: 'The conversation history requires additional explicit permissions.',
  NOT_FOUND: 'The requested resource was not found.',
};
export function failureResponse(error: unknown, context: Context<ApiEnv>): Response {
  let status = 500;
  let code = 'OPERATION_FAILED';
  let message = 'The request could not be completed. Check the current state before retrying.';
  if (error instanceof ApiFailure) {
    ({ status, code, message } = error);
  } else if (error instanceof z.ZodError) {
    // All request validation goes through parseInput. Remaining schema failures are invalid service projections.
    status = 500;
    code = 'INVALID_RESPONSE';
    message = 'The service returned an invalid response.';
  } else if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) {
    status = 499;
    code = 'CANCELLED';
    message = 'Observation was cancelled. Cancellation does not undo a submitted order.';
  } else if (error !== null && typeof error === 'object' && 'code' in error && 'status' in error) {
    if (
      typeof error.code === 'string' &&
      /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code) &&
      typeof error.status === 'number' &&
      Number.isInteger(error.status) &&
      error.status >= 400 &&
      error.status <= 599
    ) {
      status = error.status;
      code = error.code;
      message =
        messages[code] ??
        (code.startsWith('PROTECTION_')
          ? '账户保护已阻止新增提交，请重新核对账户和订单。'
          : message);
    }
  }
  // Never serialize upstream messages, request headers, stacks or error.details.
  const traceId = context.get('traceId') ?? randomUUID();
  const requestId = context.get('requestTaskId') ?? randomUUID();
  return Response.json(
    {
      ok: false,
      error: { code, message, details: {} },
      traceId,
    },
    {
      status,
      headers: {
        ...responseHeaders,
        'x-trading-trace-id': traceId,
        'x-trading-request-id': requestId,
      },
    },
  );
}
