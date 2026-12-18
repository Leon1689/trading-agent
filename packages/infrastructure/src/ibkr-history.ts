import { z } from 'zod';
import { decodeWireJson } from '../../contracts/src/wire-json.ts';
import {
  historyDay,
  PaperHistoryHeaderSchema,
  PaperHistoryOmissionsSchema,
  historyConfirmationFields,
  PaperHistoryRowsSchema,
  PaperHistoryWindowSchema,
  PaperHistoryItemSchema,
  PaperHistoryTargetSchema,
  type PaperHistoryTarget,
  type PaperHistoryResult,
} from '../../contracts/src/ibkr-history.ts';

const day = 86_400_000;
const status = (time: number) =>
  ({
    checkedAt: new Date(time).toISOString(),
    orderStatusVerified: false,
    orderSubmitted: false,
  }) as const;
type Reason = Extract<PaperHistoryResult, { state: 'NOT_VERIFIED' }>['reason'];
function unverified(reason: Reason, at: number): PaperHistoryResult {
  return { ...status(at), state: 'NOT_VERIFIED', reason };
}
function consistent(row: Record<string, unknown>, target: PaperHistoryTarget): boolean {
  return (
    [
      'acctid',
      'accountId',
      'account',
      'acct',
      'acctId',
      'account_id',
      'accountCode',
      'acctcode',
    ].every((k) => row[k] === undefined || row[k] === target.accountId) &&
    ['conid', 'conId', 'contractId', 'contract_id'].every(
      (k) => row[k] === undefined || row[k] === target.conid || row[k] === String(target.conid),
    ) &&
    (row.currency === undefined || row.currency === 'USD')
  );
}
function direction(value: unknown): 'BUY' | 'SELL' | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (!/^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,12})?$/.test(String(value)) || !/[1-9]/.test(String(value)))
    return null;
  return String(value).startsWith('-') ? 'SELL' : 'BUY';
}

/** Activity has no proven order linkage. Never convert these observations to a broker receipt. */
export function observePaperActivity(
  raw: unknown,
  selected: PaperHistoryTarget,
  at: number,
): PaperHistoryResult {
  const target = PaperHistoryTargetSchema.parse(selected);
  const header = PaperHistoryHeaderSchema.safeParse(raw).data;
  if (!header) {
    // Never copy arbitrary response keys, provider error text or account data into the result.
    const partial = PaperHistoryOmissionsSchema.safeParse(raw).data;
    if (partial && consistent(partial, target)) {
      const missing = historyConfirmationFields.filter((key) => !Object.hasOwn(partial, key));
      if (missing.length)
        return { ...status(at), state: 'NOT_VERIFIED', reason: 'HEADER', missing };
    }
    return unverified('HEADER', at);
  }
  if (!consistent(header, target)) return unverified('SCOPE', at);
  const period = PaperHistoryWindowSchema.safeParse(raw).data;
  // Allow day boundaries in the reporting time zone. Older or wider results may be the default 90-day query.
  if (
    !period ||
    period.from >= period.to ||
    period.from < at - 9 * day ||
    period.from > at ||
    period.to > at + day ||
    period.to < at - 2 * day
  )
    return unverified('WINDOW', at);
  const data = PaperHistoryRowsSchema.safeParse(raw).data;
  if (!data) return unverified('ITEMS', at);
  let same = false;
  for (const row of data.transactions) {
    const x = PaperHistoryItemSchema.safeParse(row).data;
    if (
      !x ||
      !consistent(row, target) ||
      x.acctid !== target.accountId ||
      x.conid !== String(target.conid)
    )
      return unverified('SCOPE', at);
    const when = historyDay(x.date);
    if (when === null || when < period.from || when > period.to || when > at)
      return unverified('WINDOW', at);
    const side = x.type.toUpperCase();
    if (
      !['BUY', 'SELL'].includes(side) ||
      side !== direction(row.qty) ||
      (row.side !== undefined && row.side !== side && row.side !== x.type) ||
      (row.quantity !== undefined && String(row.quantity) !== String(row.qty))
    )
      return unverified('DIRECTION', at);
    if (side === target.side) same = true;
  }
  return {
    ...status(at),
    state: !data.transactions.length ? 'EMPTY' : same ? 'SAME_DIRECTION' : 'OTHER_ACTIVITY',
    from: new Date(period.from).toISOString(),
    to: new Date(period.to).toISOString(),
    includesRealTime: header.includesRealTime,
  };
}

export async function readStockActivity(
  base: string,
  selected: PaperHistoryTarget,
  signal: AbortSignal,
  now: () => number,
  send: typeof fetch = fetch,
): Promise<PaperHistoryResult> {
  const target = PaperHistoryTargetSchema.parse(selected);
  if (!stockHistoryBase(base)) throw new Error('INVALID_HISTORY_GATEWAY');
  signal.throwIfAborted();
  let response: Response;
  try {
    response = await send(base + '/pa/transactions', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({
        acctIds: [target.accountId],
        conids: [target.conid],
        currency: 'USD',
        // Both IBKR JSON request examples use a number. Do not retry with a different encoding.
        days: 7,
      }),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
  } catch {
    signal.throwIfAborted();
    return unverified('SERVICE', now());
  }
  const reader = response.body?.getReader();
  try {
    signal.throwIfAborted();
    if (response.redirected || (response.url && response.url !== base + '/pa/transactions'))
      return unverified('SERVICE', now());
    if (Number.isInteger(response.status) && response.status >= 400 && response.status <= 599)
      return {
        ...status(now()),
        state: 'NOT_VERIFIED',
        reason: 'SERVICE',
        httpStatus: response.status,
      };
    if (response.status !== 200 || !reader) return unverified('SERVICE', now());
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const part = await reader.read();
      signal.throwIfAborted();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > 524288) return unverified('SHAPE', now());
      chunks.push(part.value);
    }
    const raw = decodeWireJson(Buffer.concat(chunks), (key, value, context) =>
      key === 'qty' && typeof value === 'number' ? context?.source : value,
    );
    return observePaperActivity(raw, target, now());
  } catch {
    signal.throwIfAborted();
    return unverified('SHAPE', now());
  } finally {
    await reader?.cancel().catch(() => undefined);
    reader?.releaseLock();
  }
}

export function stockHistoryBase(base: string): boolean {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0' || !URL.canParse(base)) return false;
  const url = new URL(base);
  return Number(url.port) >= 1024 && base === 'https://localhost:' + url.port + '/v1/api';
}
const ready = z.object({
  authenticated: z.literal(true),
  connected: z.literal(true),
  competing: z.literal(false),
  established: z.literal(true).optional(),
  error: z.union([z.literal(''), z.literal(false)]).nullish(),
});
export async function historySession(
  base: string,
  signal: AbortSignal,
  send: typeof fetch = fetch,
): Promise<boolean> {
  signal.throwIfAborted();
  if (!stockHistoryBase(base)) return false;
  const endpoint = base + '/iserver/auth/status';
  const r = await send(endpoint, {
    method: 'POST',
    headers: { accept: 'application/json' },
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  const stream = r.body?.getReader();
  try {
    if (!stream || r.status !== 200 || r.redirected || (r.url && r.url !== endpoint)) return false;
    const bytes: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const part = await stream.read();
      signal.throwIfAborted();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > 65536) return false;
      bytes.push(part.value);
    }
    return ready.safeParse(decodeWireJson(Buffer.concat(bytes))).success;
  } catch {
    signal.throwIfAborted();
    return false;
  } finally {
    await stream?.cancel().catch(() => undefined);
    stream?.releaseLock();
  }
}
