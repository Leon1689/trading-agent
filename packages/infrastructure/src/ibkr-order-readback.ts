import {
  orderAliasesDisagree,
  canonicalOrderStatus,
  decimalAliasesConflict,
  executionPriceConflict,
  orderIdentityChanged,
  contracts,
} from '../../domain/src/order-observation.ts';
import { compareRecentFills, type FillCheck } from '../../domain/src/recent-fills.ts';
import { verifiedDetail } from './ibkr-paper-detail.ts';
import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  ClientOrderIdSchema,
  PaperAccountSchema,
  PaperOrderIdSchema,
  PaperOrderSchema,
  PaperOrdersSchema,
  PaperSessionSchema,
  paperObservationAliases,
} from '../../contracts/src/ibkr-paper.ts';
import { parseWireJson } from '../../contracts/src/wire-json.ts';
import { sourceTime } from '../../domain/src/value-account.ts';
import { LookupStatusSchema, OrderReceiptSchema } from '../../contracts/src/orders.ts';
import {
  orderReceiptQuantities,
  preservesObservedFill,
} from '../../domain/src/order-receipt-quantities.ts';
import type { ReadOnlyTransport } from './read-transport.ts';

const localSchema = z.strictObject({
  fields: PaperOrderSchema,
  client: ClientOrderIdSchema,
  broker: PaperOrderIdSchema.pipe(z.string().regex(/^[1-9]\d{0,29}$/)),
  budgetSubmittedAt: z.iso.datetime().nullable(),
  receiptKind: z.enum(['null', 'object']).nullable(),
  receipt: OrderReceiptSchema.extend({
    status: LookupStatusSchema.nullable(),
    orderId: PaperOrderIdSchema.nullable(),
  }),
});
type Original = z.infer<typeof localSchema>;
type Reader = Pick<ReadOnlyTransport, 'get'>;

export interface PaperReadback {
  checkedAt: string;
  order: 'MISSING' | 'UNVERIFIED' | 'MATCHED';
  status?: string;
  filled?: string;
  remaining?: string;
  validityDiffers?: boolean;
  validityUnknown?: true;
  detail?:
    | { kind: 'UNVERIFIED' | 'UNAVAILABLE' }
    | { kind: 'DETAIL_ONLY'; status: string; validityDiffers: boolean };
  quantityCheck: FillCheck;
  executions: 'NO_MATCH' | 'LINKED' | 'UNVERIFIED';
}
function fail(code: string): never {
  throw Object.assign(new Error(code), { code });
}
function privateFile(path: string): void {
  const stat = lstatSync(path);
  if (
    stat.isSymbolicLink() ||
    !stat.isFile() ||
    stat.nlink !== 1 ||
    (process.getuid && stat.uid !== process.getuid())
  )
    fail('PRIVATE_HISTORY');
}
// SQLite json_extract turns booleans into 0/1. Project only the order evidence,
// preserving the original JSON types and excluding notes, approvals and warnings.
const receiptColumns = [
  ...Object.keys(paperObservationAliases),
  'snapshot',
  'account',
  'conid',
  'side',
]
  .map((key) => "'" + key + "', body -> '$.receipt." + key + "'")
  .join(',');
function original(root: string, id: string): Original {
  const base = join(realpathSync(root), '.trading-agent-ibkr-paper');
  const dir = join(base, createHash('sha256').update(id).digest('hex'));
  for (const path of [base, dir]) {
    const stat = lstatSync(path);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (stat.mode & 0o077) !== 0 ||
      (process.getuid && stat.uid !== process.getuid())
    )
      fail('PRIVATE_HISTORY');
  }
  const path = join(dir, 'workbench.sqlite');
  privateFile(path);
  for (const ext of ['-shm', '-wal', '-journal']) {
    if (lstatSync(path + ext, { throwIfNoEntry: false })) privateFile(path + ext);
  }
  // Never retrieve approvals, warning ids, or chat content. Never create a database.
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT json_extract(body,'$.fields') AS fields, json_extract(body,'$.clientOrderId') AS client,
          body -> '$.brokerOrderId' AS broker, json_extract(body,'$.budgetSubmittedAt') AS budgetSubmittedAt,
          json_type(body,'$.receipt') AS receiptKind, json_object(${receiptColumns}) AS receipt
          FROM records WHERE kind='tradeIntent' AND json_extract(body,'$.brokerOrderId') IS NOT NULL LIMIT 2`,
      )
      .all();
    if (rows.length !== 1 || !rows[0] || typeof rows[0].fields !== 'string')
      fail('SINGLE_ORIGINAL_REQUIRED');
    const { fields, broker, receipt, ...symbols } = rows[0];
    if (typeof broker !== 'string' || typeof receipt !== 'string') fail('PRIVATE_HISTORY');
    const parsed = localSchema.safeParse({
      ...symbols,
      fields: parseWireJson(fields),
      broker: parseWireJson(broker),
      receipt: parseWireJson(receipt, (_key, value, context) =>
        typeof value === 'number' ? (context?.source ?? value) : value,
      ),
    });
    if (!parsed.success || parsed.data.fields.accountId !== id) fail('PRIVATE_HISTORY');
    const row = parsed.data;
    if (
      !orderReceiptQuantities({
        fields: row.fields,
        brokerOrderId: row.broker,
        clientOrderId: row.client,
        receipt: row.receipt,
      }).consistent
    )
      fail('PRIVATE_HISTORY');
    return parsed.data;
  } finally {
    db.close();
  }
}
const keyed = z.object({
  account: z.string().nullish(),
  accountId: z.string().nullish(),
  acct: z.string().nullish(),
  acctId: z.string().nullish(),
  account_id: z.string().nullish(),
  acctcode: z.string().nullish(),
  accountCode: z.string().nullish(),
  order_clearing_account: z.string().nullish(),
  orderId: PaperOrderIdSchema.optional(),
  order_id: PaperOrderIdSchema.optional(),
  order_ref: z.string().nullish(),
  orderRef: z.string().nullish(),
  clientOrderId: z.string().nullish(),
  cOID: z.string().nullish(),
  local_order_id: z.string().nullish(),
  quantity: z.unknown().optional(),
  totalSize: z.unknown().optional(),
  filled: z.unknown().optional(),
  remaining: z.unknown().optional(),
  filledQuantity: z.unknown().optional(),
  remainingQuantity: z.unknown().optional(),
  executionId: z.unknown().optional(),
  conid: z
    .union([z.string().regex(/^[1-9]\d{0,14}$/), z.number().int().positive().safe()])
    .optional(),
  side: z.string().nullish(),
  ticker: z.string().nullish(),
  symbol: z.string().nullish(),
  cashCcy: z.string().nullish(),
  secType: z.string().nullish(),
  sec_type: z.string().nullish(),
  currency: z.string().nullish(),
  conidEx: z.string().nullish(),
  conidex: z.union([z.string(), z.number().int().positive().safe()]).nullish(),
  instrumentId: z.union([z.string(), z.number().int().positive().safe()]).nullish(),
  execution_id: z.unknown().optional(),
  size: z.unknown().optional(),
  price: z.unknown().optional(),
  trade_time: z.unknown().optional(),
  trade_time_r: z.unknown().optional(),
});
type Row = z.infer<typeof keyed>;
// trade_time is UTC to the second. trade_time_r may include milliseconds.
// A later cancellation can replace submissionStartedAt. Only the original
// budgetSubmittedAt is a stable lower bound when the record provides one.
function conflictingTradeTime(row: Row, order: Original): boolean {
  const { trade_time: utc, trade_time_r: epoch } = row;
  if (utc == null && epoch == null) return false;
  let millis: number | null = null;
  if (epoch != null) {
    if (
      (typeof epoch !== 'number' && typeof epoch !== 'string') ||
      !/^[1-9]\d{9}(?:\d{3})?$/.test(String(epoch))
    )
      return true;
    millis = Number(epoch) * (String(epoch).length === 10 ? 1000 : 1);
  }
  if (utc != null) {
    if (typeof utc !== 'string' || !/^\d{8}-\d{2}:\d{2}:\d{2}$/.test(utc)) return true;
    const parsed = sourceTime(
      utc.slice(0, 4) + '-' + utc.slice(4, 6) + '-' + utc.slice(6, 8) + 'T' + utc.slice(9) + 'Z',
    );
    if (parsed === null || (millis !== null && Math.floor(millis / 1000) * 1000 !== parsed))
      return true;
    millis ??= parsed;
  }
  const lower = sourceTime(order.budgetSubmittedAt);
  const from =
    lower === null ? null : String(epoch).length === 13 ? lower : Math.floor(lower / 1000) * 1000;
  // The gateway covers today and the preceding six days. Allow for the
  // account's calendar crossing midnight on a different date from UTC.
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const earliest = (Math.floor(now / day) - 7) * day;
  return millis === null || millis < earliest || millis > now || (from !== null && millis < from);
}
function identity(x: Row, order: Original, execution = false): 'OTHER' | 'LINKED' | 'CONFLICT' {
  const accounts = [
    x.account,
    x.accountId,
    x.acct,
    x.acctId,
    x.account_id,
    x.acctcode,
    x.accountCode,
    x.order_clearing_account,
  ].filter((v) => v != null);
  const ids = [x.orderId, x.order_id].filter((v) => v != null);
  const refs = [x.order_ref, x.orderRef, x.clientOrderId, x.cOID, x.local_order_id].filter(
    (x) => x != null,
  );
  const same = ids.includes(order.broker) || refs.includes(order.client);
  const f = order.fields;
  if (!accounts.length || accounts.some((a) => a !== f.accountId)) return 'CONFLICT';
  if (execution && accounts.length === 1 && x.order_clearing_account != null) return 'CONFLICT';
  if (!same) {
    const instruments = contracts(x).filter((c) => c != null);
    const possible = !instruments.length || instruments.some((c) => String(c) === String(f.conid));
    return possible && !ids.length && !x.order_ref?.trim() ? 'CONFLICT' : 'OTHER';
  }
  if (
    ids.some((v) => v !== order.broker) ||
    refs.some((v) => v !== order.client) ||
    (execution && !ids.length && x.order_ref !== order.client) ||
    (x.executionId != null && x.executionId !== x.execution_id) ||
    (execution &&
      (decimalAliasesConflict(x.size, x.quantity) ||
        executionPriceConflict(f.side, f.limitPrice, x.price) ||
        conflictingTradeTime(x, order))) ||
    Number(x.conid) !== f.conid ||
    [x.ticker, x.symbol].some((v) => v != null && v !== f.symbol) ||
    [x.cashCcy, x.currency].some((v) => v != null && v !== f.currency) ||
    [x.secType, x.sec_type].some(
      (v) => v != null && v !== (f.assetClass === 'STOCK' ? 'STK' : 'OPT'),
    ) ||
    [x.conidEx, x.conidex, x.instrumentId].some(
      (id) => id != null && String(id) !== String(f.conid),
    ) ||
    !(f.side === 'BUY' ? ['BUY', 'B', 'BOT'] : ['SELL', 'S', 'SLD']).includes(x.side ?? '')
  )
    return 'CONFLICT';
  return 'LINKED';
}
function listing(
  raw: unknown,
  order: Original,
): Omit<PaperReadback, 'executions' | 'checkedAt' | 'quantityCheck'> {
  const uncertain = { order: 'UNVERIFIED' } as const;
  const book = PaperOrdersSchema.safeParse(raw).data;
  const keys = z.object({ orders: z.array(keyed).max(10000) }).safeParse(raw).data;
  if (!book?.snapshot || !keys) return uncertain;
  const marks = keys.orders.map((r) => identity(r, order));
  if (marks.includes('CONFLICT') || marks.filter((t) => t === 'LINKED').length > 1)
    return uncertain;
  const row = book.orders[marks.indexOf('LINKED')];
  if (!row) return { order: 'MISSING' };
  const f = order.fields;
  const status = LookupStatusSchema.safeParse(row.status);
  const receipt = { ...row, snapshot: true };
  const normalize = (v: string | null | undefined): string | null | undefined =>
    v === 'Canceled' ? 'Cancelled' : v;
  if (
    order.receipt.snapshot === true &&
    ['Filled', 'Cancelled', 'Canceled', 'Rejected', 'Expired'].includes(
      order.receipt.status ?? '',
    ) &&
    normalize(order.receipt.status) !== normalize(row.status)
  )
    return uncertain;
  if (
    !status.success ||
    orderAliasesDisagree(row) ||
    orderIdentityChanged(row, {
      fields: f,
      brokerOrderId: order.broker,
      clientOrderId: order.client,
    }) ||
    String(row.orderId) !== order.broker ||
    row.side !== f.side ||
    !/^[1-9]\d*(?:\.0+)?$/.test(String(row.totalSize)) ||
    Number(row.totalSize) !== f.quantity ||
    row.filledQuantity == null ||
    row.remainingQuantity == null ||
    !orderReceiptQuantities({ fields: f, receipt }).consistent ||
    (canonicalOrderStatus(row.status) === 'PartiallyFilled' &&
      (Number(row.filledQuantity) === 0 || Number(row.remainingQuantity) === 0)) ||
    !preservesObservedFill(
      { fields: f, receipt: { filledQuantity: order.receipt.filledQuantity } },
      receipt,
    )
  )
    return uncertain;
  const hasValidity = !!row.timeInForce?.trim();
  return {
    order: 'MATCHED',
    status: status.data,
    filled: String(row.filledQuantity),
    remaining: String(row.remainingQuantity),
    ...(!hasValidity ? { validityUnknown: true as const } : {}),
    validityDiffers: hasValidity && row.timeInForce !== f.timeInForce,
  };
}
type Fills = Pick<PaperReadback, 'executions' | 'quantityCheck'>;
const unverifiedFills: Fills = { executions: 'UNVERIFIED', quantityCheck: { state: 'UNVERIFIED' } };
function executions(raw: unknown, order: Original, filled?: string): Fills {
  const parsed = z.array(keyed).max(10000).safeParse(raw);
  if (!parsed.success) return unverifiedFills;
  const marks = parsed.data.map((r) => identity(r, order, true));
  if (marks.includes('CONFLICT')) return unverifiedFills;
  const quantityCheck = compareRecentFills(
    parsed.data,
    marks.map((m) => m === 'LINKED'),
    order.fields,
    filled,
  );
  const status =
    quantityCheck.state === 'AMBIGUOUS' || quantityCheck.state === 'UNVERIFIED'
      ? 'UNVERIFIED'
      : marks.includes('LINKED')
        ? 'LINKED'
        : 'NO_MATCH';
  return { executions: status, quantityCheck };
}
async function verify(reader: Reader, id: string): Promise<void> {
  const session = PaperSessionSchema.safeParse(await reader.get('ibkr', '/iserver/accounts')).data;
  if (
    !session?.isPaper ||
    session.selectedAccount !== id ||
    session.accounts.length !== 1 ||
    session.accounts[0] !== id
  )
    fail('IBKR_PAPER_SESSION_REQUIRED');
}
async function observeDetail(
  reader: Reader,
  order: Original,
): Promise<Pick<PaperReadback, 'detail' | 'validityUnknown'>> {
  let raw: unknown;
  try {
    raw = await reader.get('ibkr', '/iserver/account/order/status/' + order.broker);
  } catch {
    return { detail: { kind: 'UNAVAILABLE' } };
  }
  const d = verifiedDetail(raw, order.fields, order.client, order.broker);
  const known = keyed.safeParse(raw).data;
  const terminal = ['Filled', 'Cancelled', 'Canceled', 'Rejected', 'Expired'];
  if (
    !d ||
    !known ||
    identity(known, order) !== 'LINKED' ||
    (order.receipt.snapshot === true &&
      terminal.includes(order.receipt.status ?? '') &&
      order.receipt.status?.replace('Canceled', 'Cancelled') !==
        d.order_status.replace('Canceled', 'Cancelled')) ||
    !preservesObservedFill(
      { fields: order.fields, receipt: { filledQuantity: order.receipt.filledQuantity } },
      { filledQuantity: d.cum_fill },
    )
  ) {
    return { detail: { kind: 'UNVERIFIED' } };
  }
  return {
    ...(d.tif == null ? { validityUnknown: true as const } : {}),
    detail: {
      kind: 'DETAIL_ONLY',
      status: d.order_status,
      validityDiffers: d.tif != null && d.tif !== order.fields.timeInForce,
    },
  };
}
/** Read-only companion. No portfolio ledger writes, order submission, or private URL output. */
export async function recheckPaperOrder(
  root: string,
  selected: string,
  reader: Reader,
): Promise<PaperReadback> {
  const id = PaperAccountSchema.parse(selected);
  const order = original(root, id);
  await verify(reader, id);
  const read = (force: boolean): Promise<unknown> =>
    reader.get('ibkr', '/iserver/account/orders', { accountId: id, force });
  let found: ReturnType<typeof listing> = { order: 'UNVERIFIED' };
  try {
    const first = await read(true);
    const empty = PaperOrdersSchema.safeParse(first).data?.orders.length === 0;
    found = listing(empty ? await read(false) : first, order);
  } catch {
    /* Keep the source unavailable. Never infer an empty list from a failure. */
  }
  await verify(reader, id);
  // A missing list entry is not evidence of a fill or cancellation. Keep the
  // separate, potentially cached response out of order status and quantity fields.
  if (found.order === 'MISSING') {
    found = { ...found, ...(await observeDetail(reader, order)) };
    await verify(reader, id);
  }
  let trades = unverifiedFills;
  try {
    trades = executions(
      await reader.get('ibkr', '/iserver/account/trades', { days: 7 }),
      order,
      found.filled,
    );
  } catch {
    /* No retry of the execution history request. */
  }
  await verify(reader, id);
  return { ...found, ...trades, checkedAt: new Date().toISOString() };
}
