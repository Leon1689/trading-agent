import {
  hasTerminalQuantities,
  orderAliasesDisagree,
  mentionsOrder,
} from '../../domain/src/order-observation.ts';
import { requireConversion as check, currencyUnits } from '../../domain/src/paper-conversion.ts';
import {
  FxAccountsSchema,
  FxLedgerSchema,
  FxSummarySchema,
  FxPositionsSchema,
  FxOrderListSchema,
  FxListedOrderSchema,
} from '../../contracts/src/ibkr-conversion.ts';
import { ConversionObservationSchema } from '../../contracts/src/paper-conversion.ts';
import type {
  ConversionObservation,
  FxInstrument,
  ConversionEstimate,
} from '../../contracts/src/paper-conversion.ts';
import type { IbkrPaperTransport } from './ibkr-paper-transport.ts';
import type { z } from 'zod';
type Book = z.infer<typeof FxOrderListSchema>['orders'];
export const fxStamp = (v: number): string =>
  new Date(v < 10000000000 ? v * 1000 : v).toISOString();
async function book(g: IbkrPaperTransport, id: string, signal?: AbortSignal): Promise<Book> {
  const fetch = (force: boolean): Promise<unknown> =>
    g.request('GET', '/iserver/account/orders', { query: { accountId: id, force }, signal });
  const first = await fetch(true);
  const empty =
    first != null &&
    typeof first === 'object' &&
    'orders' in first &&
    Array.isArray(first.orders) &&
    first.orders.length === 0;
  const parsed = FxOrderListSchema.safeParse(empty ? await fetch(false) : first);
  check(parsed.success, 'CONVERSION_BOOK');
  const all = new Set<string>();
  for (const row of parsed.data.orders) {
    const ids = [row.account, row.acct, row.accountId].filter((x) => x !== undefined);
    check(
      !orderAliasesDisagree(row) &&
        ids.length > 0 &&
        ids.every((x) => x === id) &&
        !all.has(row.orderId),
      'CONVERSION_BOOK',
    );
    all.add(row.orderId);
  }
  return parsed.data.orders;
}
type Balances = Pick<
  ConversionEstimate,
  'settledMinor' | 'cashMinor' | 'availableMinor' | 'ledgerAt' | 'summaryAt' | 'workingOrders'
>;
export async function conversionAccount(
  g: IbkrPaperTransport,
  id: string,
  signal?: AbortSignal,
): Promise<Balances> {
  const accounts = FxAccountsSchema.safeParse(
    await g.request('GET', '/portfolio/accounts', { signal }),
  );
  const matches = accounts.data?.filter((v) => v.id === id || v.accountId === id);
  const account = matches?.[0];
  check(
    matches?.length === 1 &&
      account?.currency === 'USD' &&
      (account.id === undefined || account.id === id) &&
      (account.accountId === undefined || account.accountId === id),
    'CONVERSION_ACCOUNT',
  );
  const read = (name: string): Promise<unknown> =>
    g.request('GET', '/portfolio/' + id + '/' + name, { signal });
  const positions = FxPositionsSchema.safeParse(await read('positions/0'));
  check(
    positions.success &&
      positions.data.every((x) => x.acctId === id) &&
      new Set(positions.data.map((x) => x.conid)).size === positions.data.length,
    'CONVERSION_HOLDINGS',
  );
  const orders = await book(g, id, signal);
  check(
    orders.every(
      (o) =>
        ['Filled', 'Cancelled', 'Canceled', 'Rejected', 'Expired'].includes(o.status) &&
        hasTerminalQuantities(o),
    ),
    'CONVERSION_BUSY',
  );
  const ledger = FxLedgerSchema.safeParse(await read('ledger'));
  const summary = FxSummarySchema.safeParse(await read('summary'));
  check(
    ledger.success &&
      summary.success &&
      ledger.data.USD.acctcode === id &&
      summary.data.accountcode.value === id,
    'CONVERSION_ACCOUNT',
  );
  const usd = ledger.data.USD;
  const funds = summary.data.availablefunds;
  check(
    fxStamp(summary.data.accountcode.timestamp) === fxStamp(funds.timestamp),
    'CONVERSION_STALE',
  );
  return {
    cashMinor: String(currencyUnits(usd.cashbalance, 2)),
    settledMinor: String(currencyUnits(usd.settledcash, 2)),
    availableMinor: String(currencyUnits(funds.amount, 2)),
    workingOrders: 0,
    ledgerAt: fxStamp(usd.timestamp),
    summaryAt: fxStamp(funds.timestamp),
  };
}
export async function observeConversion(
  g: IbkrPaperTransport,
  i: FxInstrument,
  clientOrderId: string,
  orderId: string | null,
  signal?: AbortSignal,
): Promise<ConversionObservation> {
  const rows = await book(g, i.accountId, signal);
  const matches = rows.filter((r) => mentionsOrder(r, clientOrderId, orderId ?? undefined));
  const parsed = FxListedOrderSchema.safeParse(matches[0]);
  check(matches.length === 1 && parsed.success, 'CONVERSION_OBSERVATION');
  const row = parsed.data;
  check(
    row.conid === i.conid &&
      row.ticker === i.pair &&
      row.order_ref === clientOrderId &&
      (!orderId || row.orderId === orderId),
    'CONVERSION_OBSERVATION',
  );
  const seen = ConversionObservationSchema.safeParse({
    accountId: i.accountId,
    pair: i.pair,
    conid: i.conid,
    clientOrderId,
    orderId: row.orderId,
    total: row.totalSize,
    filled: row.filledQuantity,
    remaining: row.remainingQuantity,
    average: row.avgPrice && Number(row.avgPrice) > 0 ? row.avgPrice : null,
    status: row.status,
    observedAt: new Date(g.now()).toISOString(),
  });
  check(seen.success, 'CONVERSION_OBSERVATION');
  return seen.data;
}
